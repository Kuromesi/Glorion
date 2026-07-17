use uuid::Uuid;

use super::catalog::ToolScope;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolAudience {
    InternalAgent,
    Mcp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Principal {
    Anonymous,
    User(Uuid),
}

/// Authorization already established by the adapter. The runtime still checks
/// it so a new protocol adapter cannot accidentally bypass tool policy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ToolPermissions {
    scope_bits: u8,
    mutation_approved: bool,
}

impl ToolPermissions {
    pub const fn internal() -> Self {
        Self {
            scope_bits: u8::MAX,
            mutation_approved: true,
        }
    }

    pub fn scoped(scopes: impl IntoIterator<Item = ToolScope>) -> Self {
        let scope_bits = scopes
            .into_iter()
            .fold(0, |bits, scope| bits | scope_bit(scope));
        Self {
            scope_bits,
            mutation_approved: false,
        }
    }

    pub const fn allows(self, scope: ToolScope) -> bool {
        self.scope_bits & scope_bit(scope) != 0
    }

    pub const fn with_mutation_approval(mut self) -> Self {
        self.mutation_approved = true;
        self
    }

    pub const fn mutation_approved(self) -> bool {
        self.mutation_approved
    }
}

const fn scope_bit(scope: ToolScope) -> u8 {
    match scope {
        ToolScope::InteractionWrite => 1 << 0,
        ToolScope::MapsRead => 1 << 1,
        ToolScope::WeatherRead => 1 << 2,
        ToolScope::PlansRead => 1 << 3,
        ToolScope::PlansWrite => 1 << 4,
        ToolScope::PlansDelete => 1 << 5,
        ToolScope::WebSearchRead => 1 << 6,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ToolContext {
    pub principal: Principal,
    pub bound_plan_id: Option<Uuid>,
    pub conversation_id: Option<Uuid>,
    pub action_id: Uuid,
    pub audience: ToolAudience,
    pub permissions: ToolPermissions,
}
