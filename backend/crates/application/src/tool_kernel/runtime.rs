use std::{
    collections::BTreeSet,
    sync::{Arc, Mutex},
};

use rig_core::{
    completion::ToolDefinition,
    tool::{ToolDyn, ToolSet, ToolSetError},
};

use crate::{
    ai_tools::{
        AddPointTool, AskUserTool, CalculateRouteTool, DeletePointTool, GeocodeTool,
        GetPlaceDetailsTool, GetPlanTool, GetWeatherTool, ListPointsTool, MovePointTool,
        OptimizeDayTool, PendingAiPoints, PreviewPlanOptionsTool, ReverseGeocodeTool,
        SavePointTool, SearchPlacesTool, UpdatePlanTool, UpdatePointTool, ValidatePlanTool,
        WebSearchTool,
    },
    plan_service::PlanService,
    point_service::PointService,
    ports::{MapProvider, WeatherProvider, WebSearchProvider},
    route_service::RouteService,
};

use super::{
    catalog::{CatalogContext, ToolCatalog, ToolEffects},
    context::{Principal, ToolContext},
    map::ToolKernel as MapToolKernel,
};

#[derive(Debug, thiserror::Error)]
pub enum ToolRuntimeError {
    #[error("tool not available in this context: {0}")]
    NotAvailable(String),
    #[error("tool scope is not granted: {0}")]
    Forbidden(String),
    #[error("tool requires explicit mutation approval: {0}")]
    ApprovalRequired(String),
    #[error(transparent)]
    ToolSet(#[from] ToolSetError),
}

/// Composition root for the canonical agent tool set.
///
/// Both Rig and MCP obtain definitions and dispatch calls through this runtime,
/// so tool names, schemas, and business implementations cannot drift apart.
#[derive(Clone)]
pub struct ToolRuntime {
    map_provider: Arc<dyn MapProvider>,
    weather_provider: Arc<dyn WeatherProvider>,
    search_provider: Arc<dyn WebSearchProvider>,
    plan_service: Arc<PlanService>,
    point_service: Arc<PointService>,
    route_service: Arc<RouteService>,
    memory_service: Arc<crate::memory_service::MemoryService>,
    map_kernel: Arc<MapToolKernel>,
}

impl ToolRuntime {
    pub fn new(
        map_provider: Arc<dyn MapProvider>,
        weather_provider: Arc<dyn WeatherProvider>,
        search_provider: Arc<dyn WebSearchProvider>,
        plan_service: Arc<PlanService>,
        point_service: Arc<PointService>,
        route_service: Arc<RouteService>,
        memory_service: Arc<crate::memory_service::MemoryService>,
    ) -> Self {
        let map_kernel = Arc::new(MapToolKernel::new(map_provider.clone()));
        Self {
            map_provider,
            weather_provider,
            search_provider,
            plan_service,
            point_service,
            route_service,
            memory_service,
            map_kernel,
        }
    }

    pub fn tools(
        &self,
        context: ToolContext,
        pending_points: PendingAiPoints,
        effects: crate::context::effects::ToolTraceSink,
    ) -> Vec<Box<dyn ToolDyn>> {
        let is_user = matches!(context.principal, Principal::User(_));
        let mut tools: Vec<Box<dyn ToolDyn>> = vec![
            Box::new(AskUserTool),
            Box::new(SearchPlacesTool {
                kernel: self.map_kernel.clone(),
                context,
                effects: effects.clone(),
            }),
            Box::new(GetPlaceDetailsTool {
                map_provider: self.map_provider.clone(),
            }),
            Box::new(GeocodeTool {
                map_provider: self.map_provider.clone(),
            }),
            Box::new(ReverseGeocodeTool {
                map_provider: self.map_provider.clone(),
            }),
            Box::new(GetWeatherTool {
                weather_provider: self.weather_provider.clone(),
            }),
            Box::new(WebSearchTool {
                search_provider: self.search_provider.clone(),
            }),
        ];

        if let Principal::User(user_id) = context.principal {
            tools.push(Box::new(crate::ai_tools_memory::SaveMemoryTool {
                memory_service: self.memory_service.clone(),
                user_id,
            }) as Box<dyn ToolDyn>);
            tools.push(Box::new(crate::ai_tools_memory::RecallMemoryTool {
                memory_service: self.memory_service.clone(),
                user_id,
            }));
            tools.push(Box::new(crate::ai_tools_memory::UpdateProfileTool {
                memory_service: self.memory_service.clone(),
                user_id,
            }));
        }

        let Some(plan_id) = context.bound_plan_id else {
            assert_catalog_parity(&tools, false, is_user);
            return tools;
        };
        let Principal::User(user_id) = context.principal else {
            assert_catalog_parity(&tools, false, is_user);
            return tools;
        };

        tools.extend([
            Box::new(PreviewPlanOptionsTool) as Box<dyn ToolDyn>,
            Box::new(AddPointTool { pending_points }),
            Box::new(GetPlanTool {
                plan_service: self.plan_service.clone(),
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
            }),
            Box::new(ListPointsTool {
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
            }),
            Box::new(UpdatePlanTool {
                plan_service: self.plan_service.clone(),
                user_id,
                plan_id,
                action_id: context.action_id,
                effects: effects.clone(),
            }),
            Box::new(SavePointTool {
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
                action_id: context.action_id,
                effects: effects.clone(),
            }),
            Box::new(UpdatePointTool {
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
                action_id: context.action_id,
                effects: effects.clone(),
            }),
            Box::new(DeletePointTool {
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
                action_id: context.action_id,
                effects: effects.clone(),
            }),
            Box::new(MovePointTool {
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
                action_id: context.action_id,
                effects: effects.clone(),
            }),
            Box::new(CalculateRouteTool {
                route_service: self.route_service.clone(),
                user_id,
                plan_id,
                effects: effects.clone(),
            }),
            Box::new(ValidatePlanTool {
                plan_service: self.plan_service.clone(),
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
            }),
            Box::new(OptimizeDayTool {
                point_service: self.point_service.clone(),
                user_id,
                plan_id,
            }),
        ]);

        assert_catalog_parity(&tools, true, is_user);
        tools
    }

    pub async fn definitions(
        &self,
        context: ToolContext,
    ) -> Result<Vec<ToolDefinition>, ToolRuntimeError> {
        let toolset = ToolSet::from_tools_boxed(self.tools(
            context,
            empty_pending_points(),
            empty_trace_sink(),
        ));
        Ok(toolset.get_tool_definitions().await?)
    }

    pub async fn call(
        &self,
        context: ToolContext,
        name: &str,
        arguments: serde_json::Value,
    ) -> Result<String, ToolRuntimeError> {
        let catalog_context = CatalogContext {
            has_plan: context.bound_plan_id.is_some(),
            is_user: matches!(context.principal, Principal::User(_)),
        };
        let Some(spec) = ToolCatalog::find(name) else {
            return Err(ToolRuntimeError::NotAvailable(name.to_string()));
        };
        if !spec.is_available(&catalog_context) {
            return Err(ToolRuntimeError::NotAvailable(name.to_string()));
        }
        authorize(spec, &context)?;

        let toolset = ToolSet::from_tools_boxed(self.tools(
            context,
            empty_pending_points(),
            empty_trace_sink(),
        ));
        Ok(toolset.call(name, arguments.to_string()).await?)
    }
}

fn authorize(
    spec: &super::catalog::ToolSpec,
    context: &ToolContext,
) -> Result<(), ToolRuntimeError> {
    if !context.permissions.allows(spec.scope) {
        return Err(ToolRuntimeError::Forbidden(spec.scope.as_str().to_string()));
    }
    if matches!(spec.effects, ToolEffects::Write | ToolEffects::Destructive)
        && !context.permissions.mutation_approved()
    {
        return Err(ToolRuntimeError::ApprovalRequired(spec.name.to_string()));
    }
    Ok(())
}

pub fn empty_pending_points() -> PendingAiPoints {
    Arc::new(Mutex::new(Vec::new()))
}

pub fn empty_trace_sink() -> crate::context::effects::ToolTraceSink {
    crate::context::effects::new_trace_sink()
}

fn assert_catalog_parity(tools: &[Box<dyn ToolDyn>], has_plan: bool, is_user: bool) {
    let actual = tools
        .iter()
        .map(|tool| tool.name())
        .collect::<BTreeSet<_>>();
    let expected = ToolCatalog::available(&CatalogContext { has_plan, is_user })
        .into_iter()
        .map(|spec| spec.name.to_string())
        .collect::<BTreeSet<_>>();
    assert_eq!(
        actual, expected,
        "runtime tool assembly must match the canonical catalog"
    );
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::{ToolRuntimeError, authorize};
    use crate::tool_kernel::{
        catalog::{ToolCatalog, ToolScope},
        context::{Principal, ToolAudience, ToolContext, ToolPermissions},
    };

    fn mcp_context(permissions: ToolPermissions) -> ToolContext {
        ToolContext {
            principal: Principal::User(Uuid::new_v4()),
            bound_plan_id: Some(Uuid::new_v4()),
            conversation_id: None,
            action_id: Uuid::new_v4(),
            audience: ToolAudience::Mcp,
            permissions,
        }
    }

    #[test]
    fn runtime_policy_rejects_missing_scope() {
        let spec = ToolCatalog::find("get_plan").expect("get_plan");
        let context = mcp_context(ToolPermissions::scoped([ToolScope::MapsRead]));

        assert!(matches!(
            authorize(spec, &context),
            Err(ToolRuntimeError::Forbidden(_))
        ));
    }

    #[test]
    fn runtime_policy_requires_per_call_approval_for_mutations() {
        let spec = ToolCatalog::find("delete_point").expect("delete_point");
        let permissions = ToolPermissions::scoped([ToolScope::PlansDelete]);

        assert!(matches!(
            authorize(spec, &mcp_context(permissions)),
            Err(ToolRuntimeError::ApprovalRequired(_))
        ));
        assert!(authorize(spec, &mcp_context(permissions.with_mutation_approval())).is_ok());
    }
}
