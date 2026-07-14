use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};

use application::auth_service::AuthService;
use application::tool_kernel::{
    catalog::{ToolAvailability, ToolCatalog, ToolEffects, ToolScope, ToolSpec},
    context::{Principal, ToolAudience, ToolContext, ToolPermissions},
    runtime::{ToolRuntime, ToolRuntimeError},
};
use rig_core::completion::ToolDefinition;
use rmcp::{
    ErrorData, RoleServer, ServerHandler,
    model::{
        CallToolRequestParams, CallToolResult, Implementation, JsonObject, ListToolsResult,
        PaginatedRequestParams, ServerCapabilities, ServerInfo, Tool, ToolAnnotations,
    },
    service::RequestContext,
};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use uuid::Uuid;

pub(crate) fn project_definition(
    definition: &ToolDefinition,
    spec: &ToolSpec,
) -> Result<Tool, String> {
    let mut input_schema = definition
        .parameters
        .as_object()
        .cloned()
        .ok_or_else(|| format!("tool {} input schema must be an object", spec.name))?;

    if spec.availability == ToolAvailability::PlanBound {
        let properties = input_schema
            .entry("properties")
            .or_insert_with(|| Value::Object(Map::new()))
            .as_object_mut()
            .ok_or_else(|| format!("tool {} properties must be an object", spec.name))?;
        properties.entry("plan_id").or_insert_with(|| {
            json!({
                "type": "string",
                "format": "uuid",
                "description": "Travel plan UUID to operate on"
            })
        });

        let required = input_schema
            .entry("required")
            .or_insert_with(|| Value::Array(Vec::new()))
            .as_array_mut()
            .ok_or_else(|| format!("tool {} required must be an array", spec.name))?;
        if !required.iter().any(|value| value == "plan_id") {
            required.push(Value::String("plan_id".to_string()));
        }
    }
    input_schema.insert("additionalProperties".into(), Value::Bool(false));

    let mut annotations = ToolAnnotations::default();
    annotations.title = Some(definition.name.replace('_', " "));
    annotations.read_only_hint = Some(matches!(
        spec.effects,
        ToolEffects::Read | ToolEffects::Preview
    ));
    annotations.destructive_hint = Some(spec.effects == ToolEffects::Destructive);
    annotations.idempotent_hint = Some(matches!(spec.effects, ToolEffects::Read));
    annotations.open_world_hint = Some(spec.external_cost);

    let output_schema = json!({
        "type": "object",
        "required": ["ok"],
        "properties": {
            "ok": {"type": "boolean"},
            "data": {},
            "error": {
                "type": "object",
                "properties": {
                    "code": {"type": "string"},
                    "message": {"type": "string"},
                    "retryable": {"type": "boolean"}
                }
            },
            "meta": {
                "type": "object",
                "properties": {
                    "request_id": {"type": "string", "format": "uuid"}
                }
            }
        }
    })
    .as_object()
    .cloned()
    .expect("static output schema is an object");

    Ok(Tool::new(
        format!("glorion_{}", definition.name),
        definition.description.clone(),
        Arc::new(input_schema) as Arc<JsonObject>,
    )
    .with_raw_output_schema(Arc::new(output_schema))
    .with_annotations(annotations))
}

#[derive(Clone)]
pub struct CatalogMcpServer {
    runtime: Arc<ToolRuntime>,
    identity_source: IdentitySource,
    scopes: Arc<BTreeSet<ToolScope>>,
    tools: Arc<BTreeMap<String, Tool>>,
}

#[derive(Clone)]
enum IdentitySource {
    Stdio {
        auth_service: Arc<AuthService>,
        access_token: Arc<str>,
    },
    HttpRequest,
}

#[derive(Debug, Clone)]
pub(crate) struct McpRequestIdentity {
    pub user_id: Uuid,
    pub scopes: BTreeSet<ToolScope>,
}

impl CatalogMcpServer {
    pub async fn new_stdio(
        runtime: Arc<ToolRuntime>,
        auth_service: Arc<AuthService>,
        access_token: String,
        scopes: BTreeSet<ToolScope>,
    ) -> Result<Self, ToolRuntimeError> {
        let user_id = auth_service
            .verify_active_token(&access_token)
            .await
            .map_err(|_| ToolRuntimeError::Forbidden("invalid MCP identity".into()))?;
        Self::build(
            runtime,
            IdentitySource::Stdio {
                auth_service,
                access_token: access_token.into(),
            },
            scopes,
            user_id,
        )
        .await
    }

    pub async fn new_http(
        runtime: Arc<ToolRuntime>,
        scopes: BTreeSet<ToolScope>,
    ) -> Result<Self, ToolRuntimeError> {
        Self::build(runtime, IdentitySource::HttpRequest, scopes, Uuid::nil()).await
    }

    async fn build(
        runtime: Arc<ToolRuntime>,
        identity_source: IdentitySource,
        scopes: BTreeSet<ToolScope>,
        definition_user_id: Uuid,
    ) -> Result<Self, ToolRuntimeError> {
        let definition_context = ToolContext {
            principal: Principal::User(definition_user_id),
            bound_plan_id: Some(Uuid::nil()),
            conversation_id: None,
            action_id: Uuid::new_v4(),
            audience: ToolAudience::Mcp,
            permissions: ToolPermissions::scoped(scopes.iter().copied()),
        };
        let definitions = runtime.definitions(definition_context).await?;
        let tools = definitions
            .iter()
            .filter_map(|definition| {
                let spec = ToolCatalog::find(&definition.name)?;
                if !scopes.contains(&spec.scope) {
                    return None;
                }
                match project_definition(definition, spec) {
                    Ok(tool) => Some((tool.name.to_string(), tool)),
                    Err(error) => {
                        tracing::error!(tool = %definition.name, %error, "invalid canonical tool schema");
                        None
                    }
                }
            })
            .collect();

        Ok(Self {
            runtime,
            identity_source,
            scopes: Arc::new(scopes),
            tools: Arc::new(tools),
        })
    }

    async fn authenticate(
        &self,
        request_context: &RequestContext<RoleServer>,
    ) -> Result<McpRequestIdentity, ()> {
        match &self.identity_source {
            IdentitySource::Stdio {
                auth_service,
                access_token,
            } => auth_service
                .verify_active_token(access_token)
                .await
                .map(|user_id| McpRequestIdentity {
                    user_id,
                    scopes: self.scopes.as_ref().clone(),
                })
                .map_err(|_| ()),
            IdentitySource::HttpRequest => request_context
                .extensions
                .get::<axum::http::request::Parts>()
                .and_then(|parts| parts.extensions.get::<McpRequestIdentity>())
                .cloned()
                .ok_or(()),
        }
    }

    fn canonical_name<'a>(&self, mcp_name: &'a str) -> Option<&'a str> {
        let name = mcp_name.strip_prefix("glorion_").unwrap_or(mcp_name);
        ToolCatalog::find(name)
            .filter(|spec| self.scopes.contains(&spec.scope))
            .map(|_| name)
    }

    fn split_arguments(
        canonical_name: &str,
        mut arguments: JsonObject,
    ) -> Result<(Option<Uuid>, Value), Value> {
        for protected in ["user_id", "action_id", "client_id", "scopes"] {
            if arguments.contains_key(protected) {
                return Err(public_error(
                    "invalid_argument",
                    format!("{protected} is server-controlled and must not be provided"),
                    false,
                ));
            }
        }

        let spec = ToolCatalog::find(canonical_name).expect("canonical tool was checked");
        let plan_id = if spec.availability == ToolAvailability::PlanBound {
            let value = arguments
                .remove("plan_id")
                .ok_or_else(|| public_error("invalid_argument", "plan_id is required", false))?;
            let raw = value.as_str().ok_or_else(|| {
                public_error("invalid_argument", "plan_id must be a UUID string", false)
            })?;
            Some(Uuid::parse_str(raw).map_err(|_| {
                public_error("invalid_argument", "plan_id must be a valid UUID", false)
            })?)
        } else {
            None
        };

        Ok((plan_id, Value::Object(arguments)))
    }

    fn validate_arguments(
        &self,
        canonical_name: &str,
        arguments: &JsonObject,
    ) -> Result<(), Value> {
        validate_json_limits(&Value::Object(arguments.clone()), 0)?;
        let projected_name = format!("glorion_{canonical_name}");
        let allowed = self
            .tools
            .get(&projected_name)
            .and_then(|tool| tool.input_schema.get("properties"))
            .and_then(Value::as_object)
            .ok_or_else(|| public_error("invalid_argument", "tool schema is unavailable", false))?;
        if let Some(unknown) = arguments.keys().find(|name| !allowed.contains_key(*name)) {
            return Err(public_error(
                "invalid_argument",
                format!("unknown argument: {unknown}"),
                false,
            ));
        }
        Ok(())
    }
}

impl ServerHandler for CatalogMcpServer {
    fn get_info(&self) -> ServerInfo {
        ServerInfo::new(ServerCapabilities::builder().enable_tools().build()).with_server_info(
            Implementation::new("glorion-tool-kernel", env!("CARGO_PKG_VERSION"))
                .with_title("Glorion Travel Tools")
                .with_description(
                    "Travel planning tools backed by Glorion's canonical tool kernel",
                ),
        )
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let identity = self
            .authenticate(&context)
            .await
            .map_err(|_| ErrorData::invalid_request("MCP request is not authenticated", None))?;
        Ok(ListToolsResult::with_all_items(
            self.tools
                .values()
                .filter(|tool| {
                    tool.name
                        .strip_prefix("glorion_")
                        .and_then(ToolCatalog::find)
                        .is_some_and(|spec| identity.scopes.contains(&spec.scope))
                })
                .cloned()
                .collect(),
        ))
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.tools.get(name).cloned()
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        request_context: RequestContext<RoleServer>,
    ) -> Result<CallToolResult, ErrorData> {
        let requested_name = request.name.into_owned();
        let Some(canonical_name) = self.canonical_name(&requested_name) else {
            return Err(ErrorData::invalid_params(
                "unknown tool",
                Some(json!({"tool": requested_name})),
            ));
        };
        let request_id = Uuid::new_v4();
        let identity = match self.authenticate(&request_context).await {
            Ok(identity) => identity,
            Err(_) => {
                return Ok(CallToolResult::structured_error(public_error_with_request(
                    "unauthorized",
                    "The MCP access token is invalid, expired, or no longer active",
                    false,
                    request_id,
                )));
            }
        };
        let spec = ToolCatalog::find(canonical_name).expect("canonical tool was checked");
        if !identity.scopes.contains(&spec.scope) {
            return Ok(CallToolResult::structured_error(public_error_with_request(
                "forbidden",
                "The MCP token does not grant the required scope",
                false,
                request_id,
            )));
        }
        let arguments = request.arguments.unwrap_or_default();
        if let Err(error) = self.validate_arguments(canonical_name, &arguments) {
            return Ok(CallToolResult::structured_error(error));
        }
        let (plan_id, canonical_arguments) = match Self::split_arguments(canonical_name, arguments)
        {
            Ok(split) => split,
            Err(error) => return Ok(CallToolResult::structured_error(error)),
        };
        let user_id = identity.user_id;
        let interaction_payload = canonical_arguments.clone();
        let granted_scopes = identity
            .scopes
            .intersection(&self.scopes)
            .copied()
            .collect::<BTreeSet<_>>();
        let mut permissions = ToolPermissions::scoped(granted_scopes);
        if matches!(spec.effects, ToolEffects::Write | ToolEffects::Destructive) {
            let prompt = approval_prompt(spec, plan_id, &canonical_arguments);
            let approved = request_context
                .peer
                .elicit::<MutationApproval>(prompt)
                .await
                .ok()
                .flatten()
                .is_some_and(|answer| answer.approved);
            if !approved {
                return Ok(CallToolResult::structured_error(public_error_with_request(
                    "approval_required",
                    "The operation requires explicit user approval",
                    false,
                    request_id,
                )));
            }
            permissions = permissions.with_mutation_approval();
        }
        let tool_context = ToolContext {
            principal: Principal::User(user_id),
            bound_plan_id: plan_id,
            conversation_id: None,
            action_id: Uuid::new_v4(),
            audience: ToolAudience::Mcp,
            permissions,
        };
        tracing::info!(
            %request_id,
            %user_id,
            tool = canonical_name,
            plan_id = ?plan_id,
            "MCP tool invocation started"
        );

        match self
            .runtime
            .call(tool_context, canonical_name, canonical_arguments)
            .await
        {
            Ok(output) => {
                tracing::info!(
                    %request_id,
                    %user_id,
                    tool = canonical_name,
                    plan_id = ?plan_id,
                    "MCP tool invocation completed"
                );
                let result =
                    serde_json::from_str(&output).unwrap_or_else(|_| json!({"result": output}));
                let data = if spec.interactive {
                    json!({
                        "result": result,
                        "interaction": {
                            "type": canonical_name,
                            "payload": interaction_payload
                        }
                    })
                } else {
                    result
                };
                Ok(CallToolResult::structured(json!({
                    "ok": true,
                    "data": data,
                    "meta": {"request_id": request_id}
                })))
            }
            Err(error) => {
                let code = match error {
                    ToolRuntimeError::Forbidden(_) => "forbidden",
                    ToolRuntimeError::ApprovalRequired(_) => "approval_required",
                    ToolRuntimeError::NotAvailable(_) => "not_available",
                    ToolRuntimeError::ToolSet(_) => "tool_failed",
                };
                tracing::warn!(%request_id, tool = canonical_name, code, "MCP tool execution failed");
                Ok(CallToolResult::structured_error(json!({
                    "ok": false,
                    "error": {
                        "code": "tool_failed",
                        "message": "The tool could not complete the request",
                        "retryable": false
                    },
                    "meta": {"request_id": request_id}
                })))
            }
        }
    }
}

fn approval_prompt(spec: &ToolSpec, plan_id: Option<Uuid>, arguments: &Value) -> String {
    let plan = plan_id
        .map(|id| id.to_string())
        .unwrap_or_else(|| "none".to_string());
    let mut summary = serde_json::to_string(arguments).unwrap_or_else(|_| "{}".into());
    summary = summary.chars().take(500).collect();
    let risk = if spec.effects == ToolEffects::Destructive {
        "DESTRUCTIVE operation"
    } else {
        "data-changing operation"
    };
    format!(
        "Approve MCP tool `{}` for plan `{plan}`? This is a {risk}. Arguments: {summary}",
        spec.name
    )
}

#[derive(Debug, Deserialize, JsonSchema)]
struct MutationApproval {
    approved: bool,
}

rmcp::elicit_safe!(MutationApproval);

fn public_error(code: &str, message: impl Into<String>, retryable: bool) -> Value {
    json!({
        "ok": false,
        "error": {
            "code": code,
            "message": message.into(),
            "retryable": retryable
        }
    })
}

fn validate_json_limits(value: &Value, depth: usize) -> Result<(), Value> {
    if depth > 8 {
        return Err(public_error(
            "invalid_argument",
            "arguments exceed the maximum nesting depth",
            false,
        ));
    }
    match value {
        Value::String(value) if value.len() > 8_192 => Err(public_error(
            "invalid_argument",
            "an argument exceeds the maximum string length",
            false,
        )),
        Value::Array(values) if values.len() > 100 => Err(public_error(
            "invalid_argument",
            "an argument exceeds the maximum array length",
            false,
        )),
        Value::Object(values) if values.len() > 100 => Err(public_error(
            "invalid_argument",
            "arguments contain too many fields",
            false,
        )),
        Value::Array(values) => values
            .iter()
            .try_for_each(|value| validate_json_limits(value, depth + 1)),
        Value::Object(values) => values
            .values()
            .try_for_each(|value| validate_json_limits(value, depth + 1)),
        _ => Ok(()),
    }
}

fn public_error_with_request(
    code: &str,
    message: impl Into<String>,
    retryable: bool,
    request_id: Uuid,
) -> Value {
    let mut error = public_error(code, message, retryable);
    error["meta"] = json!({"request_id": request_id});
    error
}

#[cfg(test)]
mod tests {
    use application::tool_kernel::catalog::ToolCatalog;
    use rig_core::completion::ToolDefinition;
    use serde_json::json;

    use super::{CatalogMcpServer, project_definition};

    #[test]
    fn mcp_projection_adds_required_plan_id_without_mutating_canonical_schema() {
        let canonical = ToolDefinition {
            name: "delete_point".into(),
            description: "Delete a point".into(),
            parameters: json!({
                "type": "object",
                "required": ["point_id"],
                "properties": {
                    "point_id": {"type": "string"}
                }
            }),
        };
        let original = canonical.clone();
        let spec = ToolCatalog::find("delete_point").expect("catalog entry");

        let projected = project_definition(&canonical, spec).expect("valid projection");

        assert_eq!(canonical, original);
        assert_eq!(projected.name.as_ref(), "glorion_delete_point");
        assert_eq!(
            projected.input_schema["properties"]["plan_id"]["format"],
            "uuid"
        );
        assert_eq!(
            projected.input_schema["required"],
            json!(["point_id", "plan_id"])
        );
        assert_eq!(
            projected.output_schema.as_ref().unwrap()["properties"]["ok"]["type"],
            "boolean"
        );
    }

    #[test]
    fn mcp_projection_keeps_general_fields_and_rejects_unknown_arguments() {
        let canonical = ToolDefinition {
            name: "search_places".into(),
            description: "Search places".into(),
            parameters: json!({
                "type": "object",
                "required": ["keyword", "city"],
                "properties": {
                    "keyword": {"type": "string"},
                    "city": {"type": "string"}
                }
            }),
        };
        let spec = ToolCatalog::find("search_places").expect("catalog entry");

        let projected = project_definition(&canonical, spec).expect("valid projection");

        assert_eq!(
            projected.input_schema["properties"],
            canonical.parameters["properties"]
        );
        assert_eq!(
            projected.input_schema["required"],
            canonical.parameters["required"]
        );
        assert_eq!(projected.input_schema["additionalProperties"], false);
        assert!(canonical.parameters.get("additionalProperties").is_none());
    }

    #[test]
    fn split_call_moves_plan_id_to_context_binding() {
        let plan_id = uuid::Uuid::new_v4();
        let (binding, arguments) = CatalogMcpServer::split_arguments(
            "delete_point",
            json!({"plan_id": plan_id, "point_id": uuid::Uuid::new_v4()})
                .as_object()
                .unwrap()
                .clone(),
        )
        .expect("valid plan binding");

        assert_eq!(binding, Some(plan_id));
        assert!(arguments.get("plan_id").is_none());
        assert!(arguments.get("point_id").is_some());
    }

    #[test]
    fn split_call_rejects_server_controlled_identity_fields() {
        let error = CatalogMcpServer::split_arguments(
            "search_places",
            json!({"keyword": "西湖", "city": "杭州", "user_id": uuid::Uuid::new_v4()})
                .as_object()
                .unwrap()
                .clone(),
        )
        .expect_err("user_id must never come from tool arguments");

        assert_eq!(error["error"]["code"], "invalid_argument");
    }
}
