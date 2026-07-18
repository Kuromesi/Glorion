//! Application configuration loaded from a TOML file (`CONFIG_PATH`, default
//! `config.toml`) with per-field defaults and environment-variable overrides.
//!
//! Precedence: built-in defaults < TOML < environment variables. Secrets
//! (`JWT_SECRET`, `API_KEY_SECRET`, `DATABASE_URL`, `LLM_*`, `AMAP_*`, …) are
//! intentionally NOT part of this file — they stay in the environment.

use serde::Deserialize;

/// IP-based rate limits. `*_per_sec` is sustained requests/second; `*_burst` is
/// how many may arrive at once before throttling.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct RateLimitConfig {
    pub auth_per_sec: u64,
    pub auth_burst: u32,
    pub global_per_sec: u64,
    pub global_burst: u32,
}

impl Default for RateLimitConfig {
    fn default() -> Self {
        Self {
            auth_per_sec: 1,
            auth_burst: 5,
            global_per_sec: 20,
            global_burst: 60,
        }
    }
}

/// AI usage limits.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct AiConfig {
    /// Per-user/day cap on calls that use the platform's default LLM key.
    pub daily_limit: i32,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self { daily_limit: 50 }
    }
}

/// Web search provider configuration.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct SearchConfig {
    /// Provider backend: "tavily" or "bailian".
    pub provider: String,
}

impl Default for SearchConfig {
    fn default() -> Self {
        Self {
            provider: "bailian".into(),
        }
    }
}

/// Photo upload limits.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct UploadsConfig {
    pub max_files: usize,
    pub max_file_bytes: usize,
    pub max_body_bytes: usize,
}

impl Default for UploadsConfig {
    fn default() -> Self {
        Self {
            max_files: 9,
            max_file_bytes: 5 * 1024 * 1024,
            max_body_bytes: 20 * 1024 * 1024,
        }
    }
}

/// Auth/token settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct AuthConfig {
    pub access_token_ttl_secs: i64,
}

impl Default for AuthConfig {
    fn default() -> Self {
        Self {
            access_token_ttl_secs: 900,
        }
    }
}

fn default_api_format() -> String {
    "openai".into()
}

/// A model entry: display fields plus optional per-model provider overrides.
/// Unset overrides fall back to the global `api_format` and the `LLM_*` env vars.
#[derive(Debug, Clone, Deserialize)]
pub struct RawModel {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub api_format: Option<String>,
    pub base_url: Option<String>,
    pub api_key_env: Option<String>,
    pub max_tokens: Option<u64>,
    pub context_window: Option<u64>,
}

/// The `[models]` section. Required — the app cannot resolve an LLM without it.
#[derive(Debug, Clone, Deserialize)]
pub struct ModelsConfig {
    pub default_model: String,
    /// General-purpose fast/cheap model for lightweight, latency-sensitive or
    /// background tasks (e.g. plan-title generation; future summarize/classify).
    /// Falls back to `default_model` when unset. The id must be resolvable:
    /// either a `[[models.list]]` entry, or any model the default LLM gateway
    /// (`LLM_BASE_URL`) serves.
    #[serde(default)]
    pub fast_model: Option<String>,
    #[serde(default = "default_api_format")]
    pub api_format: String,
    /// `[[models.list]]` entries.
    #[serde(default)]
    pub list: Vec<RawModel>,
}

/// Admin bootstrap identity. Password comes from env `ADMIN_PASSWORD`, never here.
#[derive(Debug, Clone, Deserialize)]
pub struct AdminConfig {
    pub email: String,
    pub display_name: String,
}

/// Root application config.
#[derive(Debug, Clone, Deserialize)]
pub struct AppConfig {
    #[serde(default)]
    pub rate_limit: RateLimitConfig,
    #[serde(default)]
    pub ai: AiConfig,
    #[serde(default)]
    pub search: SearchConfig,
    #[serde(default)]
    pub uploads: UploadsConfig,
    #[serde(default)]
    pub auth: AuthConfig,
    pub models: ModelsConfig,
    #[serde(default)]
    pub admin: Option<AdminConfig>,
}

impl AppConfig {
    /// Parse from a TOML string. Missing tunable sections/fields fall back to
    /// their defaults; the `[models]` section is required.
    pub fn parse(toml_str: &str) -> Result<Self, toml::de::Error> {
        toml::from_str(toml_str)
    }

    /// Apply environment-variable overrides on top of the parsed config.
    /// `get` looks up an env var by name (injectable for tests). An unset or
    /// unparseable variable leaves the TOML/default value untouched.
    pub fn apply_env_overrides(&mut self, get: impl Fn(&str) -> Option<String>) {
        if let Some(v) = get("RATE_LIMIT_AUTH_PER_SEC").and_then(|s| s.parse().ok()) {
            self.rate_limit.auth_per_sec = v;
        }
        if let Some(v) = get("RATE_LIMIT_AUTH_BURST").and_then(|s| s.parse().ok()) {
            self.rate_limit.auth_burst = v;
        }
        if let Some(v) = get("RATE_LIMIT_GLOBAL_PER_SEC").and_then(|s| s.parse().ok()) {
            self.rate_limit.global_per_sec = v;
        }
        if let Some(v) = get("RATE_LIMIT_GLOBAL_BURST").and_then(|s| s.parse().ok()) {
            self.rate_limit.global_burst = v;
        }
        // Keep the historical positivity filter for the AI quota.
        if let Some(v) = get("AI_DAILY_LIMIT")
            .and_then(|s| s.parse::<i32>().ok())
            .filter(|n| *n > 0)
        {
            self.ai.daily_limit = v;
        }
        if let Some(v) = get("SEARCH_PROVIDER") {
            self.search.provider = v;
        }
        if let Some(v) = get("UPLOAD_MAX_FILES").and_then(|s| s.parse().ok()) {
            self.uploads.max_files = v;
        }
        if let Some(v) = get("UPLOAD_MAX_FILE_BYTES").and_then(|s| s.parse().ok()) {
            self.uploads.max_file_bytes = v;
        }
        if let Some(v) = get("UPLOAD_MAX_BODY_BYTES").and_then(|s| s.parse().ok()) {
            self.uploads.max_body_bytes = v;
        }
        if let Some(v) = get("AUTH_ACCESS_TOKEN_TTL_SECS").and_then(|s| s.parse().ok()) {
            self.auth.access_token_ttl_secs = v;
        }
    }
}

/// Load config from `CONFIG_PATH` (default `config.toml`), then apply env
/// overrides. Panics if the file is missing or malformed — `[models]` is
/// required to boot.
pub fn load_config() -> AppConfig {
    let path = std::env::var("CONFIG_PATH").unwrap_or_else(|_| "config.toml".into());
    let content = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("Failed to read config file {path}: {e}"));
    let mut cfg = AppConfig::parse(&content)
        .unwrap_or_else(|e| panic!("Failed to parse config file {path}: {e}"));
    cfg.apply_env_overrides(|k| std::env::var(k).ok());
    cfg
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    const FULL: &str = r#"
[rate_limit]
auth_per_sec = 2
auth_burst = 10
global_per_sec = 50
global_burst = 100

[ai]
daily_limit = 25

[search]
provider = "bailian"

[uploads]
max_files = 3
max_file_bytes = 1024
max_body_bytes = 2048

[auth]
access_token_ttl_secs = 600

[models]
default_model = "m1"
api_format = "openai"

  [[models.list]]
  id = "m1"
  name = "M1"
  provider = "P"
  description = "d"
  tags = ["x"]
  context_window = 16384

  [[models.list]]
  id = "m2"
  name = "M2"
  provider = "P"
  description = "d2"
"#;

    #[test]
    fn parses_full_config() {
        let c = AppConfig::parse(FULL).unwrap();
        assert_eq!(c.rate_limit.auth_per_sec, 2);
        assert_eq!(c.rate_limit.global_burst, 100);
        assert_eq!(c.ai.daily_limit, 25);
        assert_eq!(c.search.provider, "bailian");
        assert_eq!(c.uploads.max_files, 3);
        assert_eq!(c.uploads.max_body_bytes, 2048);
        assert_eq!(c.auth.access_token_ttl_secs, 600);
        assert_eq!(c.models.default_model, "m1");
        assert_eq!(c.models.list.len(), 2);
        assert_eq!(c.models.list[0].tags, vec!["x"]);
        assert_eq!(c.models.list[0].context_window, Some(16_384));
        assert_eq!(c.models.list[1].context_window, None);
    }

    #[test]
    fn missing_tunable_sections_use_defaults() {
        let c = AppConfig::parse("[models]\ndefault_model = \"m1\"\n").unwrap();
        assert_eq!(c.rate_limit.global_per_sec, 20);
        assert_eq!(c.rate_limit.auth_burst, 5);
        assert_eq!(c.uploads.max_files, 9);
        assert_eq!(c.uploads.max_file_bytes, 5 * 1024 * 1024);
        assert_eq!(c.auth.access_token_ttl_secs, 900);
        assert_eq!(c.ai.daily_limit, 50);
        assert_eq!(c.search.provider, "bailian");
        assert_eq!(c.models.api_format, "openai");
        assert!(c.models.list.is_empty());
    }

    #[test]
    fn partial_section_fills_missing_fields() {
        let c =
            AppConfig::parse("[rate_limit]\nauth_per_sec = 7\n[models]\ndefault_model = \"m\"\n")
                .unwrap();
        assert_eq!(c.rate_limit.auth_per_sec, 7); // from TOML
        assert_eq!(c.rate_limit.auth_burst, 5); // default fills the gap
        assert_eq!(c.rate_limit.global_per_sec, 20); // default
    }

    #[test]
    fn env_overrides_win_over_toml() {
        let mut c = AppConfig::parse(FULL).unwrap();
        let map = HashMap::from([
            ("RATE_LIMIT_GLOBAL_PER_SEC".to_string(), "99".to_string()),
            ("UPLOAD_MAX_FILES".to_string(), "4".to_string()),
            ("AUTH_ACCESS_TOKEN_TTL_SECS".to_string(), "120".to_string()),
        ]);
        c.apply_env_overrides(|k| map.get(k).cloned());
        assert_eq!(c.rate_limit.global_per_sec, 99); // overridden
        assert_eq!(c.rate_limit.auth_per_sec, 2); // untouched (from TOML)
        assert_eq!(c.uploads.max_files, 4);
        assert_eq!(c.auth.access_token_ttl_secs, 120);
    }

    #[test]
    fn unparseable_or_nonpositive_env_is_ignored() {
        let mut c = AppConfig::parse(FULL).unwrap();
        let map = HashMap::from([
            (
                "RATE_LIMIT_GLOBAL_PER_SEC".to_string(),
                "notanumber".to_string(),
            ),
            ("AI_DAILY_LIMIT".to_string(), "0".to_string()), // filtered: must be > 0
        ]);
        c.apply_env_overrides(|k| map.get(k).cloned());
        assert_eq!(c.rate_limit.global_per_sec, 50); // unchanged from TOML
        assert_eq!(c.ai.daily_limit, 25); // unchanged, 0 rejected
    }

    #[test]
    fn missing_models_section_is_error() {
        assert!(AppConfig::parse("[rate_limit]\nauth_per_sec = 1\n").is_err());
    }

    #[test]
    fn parses_admin_section() {
        let toml =
            "[models]\ndefault_model=\"m\"\n[admin]\nemail=\"a@b.com\"\ndisplay_name=\"Root\"\n";
        let c = AppConfig::parse(toml).unwrap();
        let admin = c.admin.expect("admin section");
        assert_eq!(admin.email, "a@b.com");
        assert_eq!(admin.display_name, "Root");
    }

    #[test]
    fn admin_section_is_optional() {
        let c = AppConfig::parse("[models]\ndefault_model=\"m\"\n").unwrap();
        assert!(c.admin.is_none());
    }
}
