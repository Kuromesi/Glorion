use crate::http_client;
use application::ports::WebSearchProvider;
use async_trait::async_trait;
use domain::error::DomainError;
use domain::web_search::WebSearchResult;
use serde::Deserialize;

pub struct TavilyProvider {
    client: reqwest::Client,
    api_key: String,
}

impl TavilyProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: http_client(),
            api_key,
        }
    }
}

#[derive(Deserialize)]
struct TavilyResponse {
    results: Vec<TavilyResult>,
}

#[derive(Deserialize)]
struct TavilyResult {
    title: String,
    url: String,
    content: String,
    score: f64,
}

#[async_trait]
impl WebSearchProvider for TavilyProvider {
    async fn search(
        &self,
        query: &str,
        max_results: u32,
    ) -> Result<Vec<WebSearchResult>, DomainError> {
        if self.api_key.is_empty() {
            return Err(DomainError::Internal(
                "TAVILY_API_KEY not configured".into(),
            ));
        }

        let resp = self
            .client
            .post("https://api.tavily.com/search")
            .json(&serde_json::json!({
                "api_key": self.api_key,
                "query": query,
                "max_results": max_results.min(20),
                "search_depth": "basic",
            }))
            .send()
            .await
            .map_err(|e| DomainError::Internal(format!("tavily request failed: {e}")))?
            .error_for_status()
            .map_err(|e| DomainError::Internal(format!("tavily returned error status: {e}")))?
            .json::<TavilyResponse>()
            .await
            .map_err(|e| DomainError::Internal(format!("tavily parse failed: {e}")))?;

        Ok(resp
            .results
            .into_iter()
            .map(|r| WebSearchResult {
                title: r.title,
                url: r.url,
                content: r.content,
                score: r.score,
            })
            .collect())
    }
}
