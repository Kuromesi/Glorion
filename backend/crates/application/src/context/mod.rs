//! Layered LLM context assembly: plan snapshot, tool-effect history, rolling
//! summary, and a heuristic token budget. Pure, unit-testable building blocks
//! consumed by `ai_service`.

pub mod builder;
pub mod effects;
pub mod snapshot;
pub mod summary;
pub mod tokens;
