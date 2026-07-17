use serde::{Deserialize, Serialize};

/// A single web search result returned by a search provider.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebSearchResult {
    pub title: String,
    pub url: String,
    /// Snippet or extracted text content from the source page.
    pub content: String,
    /// Relevance score from the provider (0.0–1.0).
    pub score: f64,
}
