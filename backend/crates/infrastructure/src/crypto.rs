//! Re-export of `domain::crypto` for backward compatibility.
//! The crypto module was moved to the domain crate to avoid a circular
//! dependency between application and infrastructure.
pub use domain::crypto::*;
