#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolAvailability {
    General,
    UserScoped,
    PlanBound,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolEffects {
    Read,
    Preview,
    Write,
    Destructive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum ToolScope {
    InteractionWrite,
    MapsRead,
    WeatherRead,
    WebSearchRead,
    PlansRead,
    PlansWrite,
    PlansDelete,
}

impl ToolScope {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::InteractionWrite => "interaction:write",
            Self::MapsRead => "maps:read",
            Self::WeatherRead => "weather:read",
            Self::WebSearchRead => "web_search:read",
            Self::PlansRead => "plans:read",
            Self::PlansWrite => "plans:write",
            Self::PlansDelete => "plans:delete",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim() {
            "interaction:write" => Some(Self::InteractionWrite),
            "maps:read" => Some(Self::MapsRead),
            "weather:read" => Some(Self::WeatherRead),
            "web_search:read" => Some(Self::WebSearchRead),
            "plans:read" => Some(Self::PlansRead),
            "plans:write" => Some(Self::PlansWrite),
            "plans:delete" => Some(Self::PlansDelete),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ToolSpec {
    pub name: &'static str,
    pub availability: ToolAvailability,
    pub effects: ToolEffects,
    pub scope: ToolScope,
    pub interactive: bool,
    pub external_cost: bool,
}

impl ToolSpec {
    const fn general(
        name: &'static str,
        effects: ToolEffects,
        scope: ToolScope,
        interactive: bool,
        external_cost: bool,
    ) -> Self {
        Self {
            name,
            availability: ToolAvailability::General,
            effects,
            scope,
            interactive,
            external_cost,
        }
    }

    const fn plan(
        name: &'static str,
        effects: ToolEffects,
        scope: ToolScope,
        interactive: bool,
        external_cost: bool,
    ) -> Self {
        Self {
            name,
            availability: ToolAvailability::PlanBound,
            effects,
            scope,
            interactive,
            external_cost,
        }
    }

    const fn user_scoped(
        name: &'static str,
        effects: ToolEffects,
        scope: ToolScope,
        interactive: bool,
        external_cost: bool,
    ) -> Self {
        Self {
            name,
            availability: ToolAvailability::UserScoped,
            effects,
            scope,
            interactive,
            external_cost,
        }
    }

    pub fn is_available(self, context: &CatalogContext) -> bool {
        match self.availability {
            ToolAvailability::General => true,
            ToolAvailability::UserScoped => context.is_user,
            ToolAvailability::PlanBound => context.has_plan,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CatalogContext {
    pub has_plan: bool,
    pub is_user: bool,
}

pub struct ToolCatalog;

impl ToolCatalog {
    const TOOLS: [ToolSpec; 22] = [
        ToolSpec::general(
            "ask_user",
            ToolEffects::Preview,
            ToolScope::InteractionWrite,
            true,
            false,
        ),
        ToolSpec::user_scoped(
            "save_memory",
            ToolEffects::Write,
            ToolScope::InteractionWrite,
            false,
            false,
        ),
        ToolSpec::user_scoped(
            "update_profile",
            ToolEffects::Write,
            ToolScope::InteractionWrite,
            false,
            false,
        ),
        ToolSpec::user_scoped(
            "recall_memory",
            ToolEffects::Read,
            ToolScope::InteractionWrite,
            false,
            false,
        ),
        ToolSpec::plan(
            "preview_plan_options",
            ToolEffects::Preview,
            ToolScope::PlansRead,
            true,
            false,
        ),
        ToolSpec::general(
            "search_places",
            ToolEffects::Read,
            ToolScope::MapsRead,
            false,
            true,
        ),
        ToolSpec::plan(
            "add_point",
            ToolEffects::Preview,
            ToolScope::PlansRead,
            true,
            false,
        ),
        ToolSpec::plan(
            "list_points",
            ToolEffects::Read,
            ToolScope::PlansRead,
            false,
            false,
        ),
        ToolSpec::plan(
            "get_plan",
            ToolEffects::Read,
            ToolScope::PlansRead,
            false,
            false,
        ),
        ToolSpec::plan(
            "update_plan",
            ToolEffects::Write,
            ToolScope::PlansWrite,
            false,
            false,
        ),
        ToolSpec::plan(
            "save_point",
            ToolEffects::Write,
            ToolScope::PlansWrite,
            false,
            false,
        ),
        ToolSpec::plan(
            "update_point",
            ToolEffects::Write,
            ToolScope::PlansWrite,
            false,
            false,
        ),
        ToolSpec::plan(
            "delete_point",
            ToolEffects::Destructive,
            ToolScope::PlansDelete,
            false,
            false,
        ),
        ToolSpec::plan(
            "move_point",
            ToolEffects::Write,
            ToolScope::PlansWrite,
            false,
            false,
        ),
        ToolSpec::plan(
            "calculate_route",
            ToolEffects::Write,
            ToolScope::PlansWrite,
            false,
            true,
        ),
        ToolSpec::plan(
            "validate_plan",
            ToolEffects::Read,
            ToolScope::PlansRead,
            false,
            false,
        ),
        ToolSpec::plan(
            "optimize_day",
            ToolEffects::Read,
            ToolScope::PlansRead,
            false,
            false,
        ),
        ToolSpec::general(
            "get_place_details",
            ToolEffects::Read,
            ToolScope::MapsRead,
            false,
            true,
        ),
        ToolSpec::general(
            "geocode",
            ToolEffects::Read,
            ToolScope::MapsRead,
            false,
            true,
        ),
        ToolSpec::general(
            "reverse_geocode",
            ToolEffects::Read,
            ToolScope::MapsRead,
            false,
            true,
        ),
        ToolSpec::general(
            "get_weather",
            ToolEffects::Read,
            ToolScope::WeatherRead,
            false,
            true,
        ),
        ToolSpec::general(
            "search_web",
            ToolEffects::Read,
            ToolScope::WebSearchRead,
            false,
            true,
        ),
    ];

    pub fn all() -> &'static [ToolSpec] {
        &Self::TOOLS
    }

    pub fn available(context: &CatalogContext) -> Vec<&'static ToolSpec> {
        Self::TOOLS
            .iter()
            .filter(|spec| spec.is_available(context))
            .collect()
    }

    pub fn find(name: &str) -> Option<&'static ToolSpec> {
        Self::TOOLS.iter().find(|spec| spec.name == name)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::{CatalogContext, ToolCatalog, ToolEffects, ToolScope};

    #[test]
    fn catalog_contains_exactly_22_canonical_names() {
        let names = ToolCatalog::all()
            .iter()
            .map(|spec| spec.name)
            .collect::<BTreeSet<_>>();

        assert_eq!(
            names,
            BTreeSet::from([
                "add_point",
                "ask_user",
                "calculate_route",
                "delete_point",
                "geocode",
                "get_place_details",
                "get_plan",
                "get_weather",
                "list_points",
                "move_point",
                "optimize_day",
                "preview_plan_options",
                "reverse_geocode",
                "recall_memory",
                "save_memory",
                "save_point",
                "search_places",
                "update_plan",
                "update_point",
                "update_profile",
                "validate_plan",
                "search_web",
            ])
        );
    }

    #[test]
    fn catalog_names_are_unique() {
        let specs = ToolCatalog::all();
        let names = specs.iter().map(|spec| spec.name).collect::<BTreeSet<_>>();

        assert_eq!(names.len(), specs.len());
    }

    #[test]
    fn catalog_without_plan_contains_only_general_agent_tools() {
        let names = ToolCatalog::available(&CatalogContext {
            has_plan: false,
            is_user: false,
        })
        .iter()
        .map(|spec| spec.name)
        .collect::<BTreeSet<_>>();

        assert_eq!(
            names,
            BTreeSet::from([
                "ask_user",
                "geocode",
                "get_place_details",
                "get_weather",
                "reverse_geocode",
                "search_places",
                "search_web",
            ])
        );
    }

    #[test]
    fn catalog_for_user_without_plan_contains_memory_tools() {
        let names = ToolCatalog::available(&CatalogContext {
            has_plan: false,
            is_user: true,
        })
        .iter()
        .map(|spec| spec.name)
        .collect::<BTreeSet<_>>();

        assert!(names.contains("save_memory"));
        assert!(names.contains("recall_memory"));
        assert!(names.contains("update_profile"));
    }

    #[test]
    fn catalog_with_plan_contains_all_agent_tools() {
        assert_eq!(
            ToolCatalog::available(&CatalogContext {
                has_plan: true,
                is_user: true,
            })
            .len(),
            22
        );
    }

    #[test]
    fn catalog_records_effects_for_sensitive_tools() {
        let save = ToolCatalog::find("save_point").expect("save_point");
        let delete = ToolCatalog::find("delete_point").expect("delete_point");
        let ask = ToolCatalog::find("ask_user").expect("ask_user");

        assert_eq!(save.effects, ToolEffects::Write);
        assert_eq!(delete.effects, ToolEffects::Destructive);
        assert_eq!(delete.scope, ToolScope::PlansDelete);
        assert_eq!(save.scope, ToolScope::PlansWrite);
        assert_eq!(
            ToolCatalog::find("search_places").unwrap().scope,
            ToolScope::MapsRead
        );
        assert!(ask.interactive);
    }
}
