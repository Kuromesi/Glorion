use crate::http_client;
use application::ports::WebSearchProvider;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::web_search::WebSearchResult;
use serde::{Deserialize, Serialize};
use tracing::{debug, error, info};

const BAILIAN_MCP_URL: &str = "https://dashscope.aliyuncs.com/api/v1/mcps/WebSearch/mcp";

/// Web search provider that connects to Alibaba Cloud's Bailian (百炼) web search
/// MCP server using Streamable HTTP protocol (JSON-RPC over HTTP).
pub struct BailianSearchProvider {
    client: reqwest::Client,
    api_key: String,
}

impl BailianSearchProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: http_client(),
            api_key,
        }
    }
}

#[derive(Serialize)]
struct JsonRpcRequest {
    jsonrpc: &'static str,
    id: u64,
    method: &'static str,
    params: JsonRpcParams,
}

#[derive(Serialize)]
#[serde(untagged)]
enum JsonRpcParams {
    // MCP requires camelCase keys (protocolVersion / clientInfo).
    #[serde(rename_all = "camelCase")]
    Initialize {
        protocol_version: &'static str,
        capabilities: serde_json::Value,
        client_info: ClientInfo,
    },
    CallTool {
        name: String,
        arguments: serde_json::Value,
    },
}

#[derive(Serialize)]
struct ClientInfo {
    name: &'static str,
    version: &'static str,
}

#[derive(Deserialize)]
struct JsonRpcResponse {
    result: Option<serde_json::Value>,
    error: Option<JsonRpcError>,
}

#[derive(Deserialize)]
struct JsonRpcError {
    message: String,
}

#[async_trait]
impl WebSearchProvider for BailianSearchProvider {
    async fn search(
        &self,
        query: &str,
        max_results: u32,
    ) -> Result<Vec<WebSearchResult>, DomainError> {
        info!(
            query = query,
            max_results = max_results,
            "Starting Bailian web search"
        );

        if self.api_key.is_empty() {
            error!("BAILIAN_API_KEY not configured");
            return Err(DomainError::Internal(
                "BAILIAN_API_KEY not configured".into(),
            ));
        }

        // Step 1: Initialize MCP session
        debug!("Sending MCP initialize request");
        let init_request = JsonRpcRequest {
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: JsonRpcParams::Initialize {
                protocol_version: "2024-11-05",
                capabilities: serde_json::json!({}),
                client_info: ClientInfo {
                    name: "glorion",
                    version: "1.0.0",
                },
            },
        };

        let init_response = self
            .client
            .post(BAILIAN_MCP_URL)
            .header("Authorization", format!("Bearer {}", self.api_key))
            .header("Content-Type", "application/json")
            // MCP Streamable HTTP clients must advertise both response types.
            .header("Accept", "application/json, text/event-stream")
            .json(&init_request)
            .send()
            .await
            .map_err(|e| {
                error!(error = %e, "Bailian init request failed");
                DomainError::Internal(format!("Bailian init failed: {e}"))
            })?;

        debug!(status = %init_response.status(), "Received init response");

        let init_response = init_response.error_for_status().map_err(|e| {
            error!(error = %e, "Bailian init returned error status");
            DomainError::Internal(format!("Bailian init error: {e}"))
        })?;

        // The BaiLian WebSearch MCP is stateless and does NOT return an
        // `mcp-session-id` header (tools/call works without one). Treat the
        // session id as optional rather than hard-failing when it's absent.
        let session_id = init_response
            .headers()
            .get("mcp-session-id")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());

        info!(session_id = ?session_id, "MCP session initialized");

        // Step 2: Call the search tool. The BaiLian MCP server exposes it as
        // `bailian_web_search` (see tools/list) with a `count` argument — NOT
        // `web_search`/`max_results`.
        debug!("Sending tools/call request for bailian_web_search");
        let call_request = JsonRpcRequest {
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: JsonRpcParams::CallTool {
                name: "bailian_web_search".into(),
                arguments: serde_json::json!({
                    "query": query,
                    "count": max_results.min(20),
                }),
            },
        };

        let mut call_builder = self
            .client
            .post(BAILIAN_MCP_URL)
            .header("Authorization", format!("Bearer {}", self.api_key))
            .header("Content-Type", "application/json")
            .header("Accept", "application/json, text/event-stream");
        if let Some(sid) = &session_id {
            call_builder = call_builder.header("Mcp-Session-Id", sid);
        }
        let search_response = call_builder.json(&call_request).send().await.map_err(|e| {
            error!(error = %e, "Bailian search request failed");
            DomainError::Internal(format!("Bailian search failed: {e}"))
        })?;

        debug!(status = %search_response.status(), "Received search response");

        let response: JsonRpcResponse = search_response
            .error_for_status()
            .map_err(|e| {
                error!(error = %e, "Bailian search returned error status");
                DomainError::Internal(format!("Bailian search error: {e}"))
            })?
            .json()
            .await
            .map_err(|e| {
                error!(error = %e, "Failed to parse Bailian response");
                DomainError::Internal(format!("Bailian parse failed: {e}"))
            })?;

        if let Some(err) = response.error {
            error!(error = err.message, "Bailian MCP returned error");
            return Err(DomainError::Internal(format!(
                "Bailian MCP error: {}",
                err.message
            )));
        }

        let result = response.result.ok_or_else(|| {
            error!("Bailian MCP returned no result");
            DomainError::Internal("Bailian MCP returned no result".into())
        })?;

        debug!(result_preview = ?result, "Received MCP result");

        // Parse the MCP result (content array with text items)
        let parsed = parse_mcp_result(result)?;
        info!(result_count = parsed.len(), "Bailian search completed");
        Ok(parsed)
    }
}

/// Parse the MCP tools/call result into WebSearchResult objects.
fn parse_mcp_result(result: serde_json::Value) -> Result<Vec<WebSearchResult>, DomainError> {
    // Extract text content from the MCP response
    let content = result
        .get("content")
        .and_then(|c| c.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    if item.get("type")?.as_str()? == "text" {
                        item.get("text")?.as_str().map(|s| s.to_string())
                    } else {
                        None
                    }
                })
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();

    if content.is_empty() {
        return Ok(vec![]);
    }

    // Try to parse as JSON array of search results
    if let Ok(results) = serde_json::from_str::<Vec<WebSearchResult>>(&content) {
        return Ok(results);
    }

    // BaiLian `bailian_web_search` returns {"pages":[{snippet,title,url,...}], ...}
    if let Ok(wrapper) = serde_json::from_str::<serde_json::Value>(&content)
        && let Some(pages) = wrapper.get("pages").and_then(|v| v.as_array())
    {
        let parsed: Vec<WebSearchResult> = pages
            .iter()
            .filter_map(|p| {
                let url = p.get("url").and_then(|v| v.as_str()).unwrap_or("");
                let title = p.get("title").and_then(|v| v.as_str()).unwrap_or("");
                let snippet = p.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
                if url.is_empty() && title.is_empty() && snippet.is_empty() {
                    return None;
                }
                Some(WebSearchResult {
                    title: title.to_string(),
                    url: url.to_string(),
                    content: snippet.to_string(),
                    score: 1.0,
                })
            })
            .collect();
        if !parsed.is_empty() {
            return Ok(parsed);
        }
    }

    // Try to parse as JSON object with results array
    if let Ok(wrapper) = serde_json::from_str::<serde_json::Value>(&content)
        && let Some(results) = wrapper.get("results").and_then(|v| v.as_array())
    {
        let parsed: Vec<WebSearchResult> = results
            .iter()
            .filter_map(|r| {
                Some(WebSearchResult {
                    title: r.get("title")?.as_str()?.to_string(),
                    url: r.get("url")?.as_str()?.to_string(),
                    content: r
                        .get("content")
                        .and_then(|c| c.as_str())
                        .unwrap_or("")
                        .to_string(),
                    score: r.get("score").and_then(|s| s.as_f64()).unwrap_or(0.0),
                })
            })
            .collect();
        if !parsed.is_empty() {
            return Ok(parsed);
        }
    }

    // Fallback: return the raw text as a single result
    Ok(vec![WebSearchResult {
        title: "搜索结果".to_string(),
        url: String::new(),
        content,
        score: 1.0,
    }])
}
