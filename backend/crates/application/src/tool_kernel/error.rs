use domain::error::DomainError;

#[derive(Debug, thiserror::Error)]
pub enum ToolKernelError {
    #[error(transparent)]
    Domain(#[from] DomainError),
}
