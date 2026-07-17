use std::{collections::BTreeSet, net::SocketAddr};

use application::tool_kernel::catalog::ToolScope;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportMode {
    Stdio,
    Http,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpConfig {
    pub bind: SocketAddr,
    pub path: String,
    pub allowed_hosts: Vec<String>,
    pub allowed_origins: Vec<String>,
    pub behind_tls_proxy: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpConfig {
    pub transport: TransportMode,
    pub scopes: BTreeSet<ToolScope>,
    pub http: HttpConfig,
}

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("unsupported MCP_TRANSPORT: {0}; expected stdio or http")]
    UnknownTransport(String),
    #[error("invalid MCP_HTTP_BIND: {0}")]
    InvalidBind(String),
    #[error("MCP_HTTP_PATH must be a non-reserved static path")]
    InvalidPath,
    #[error("non-loopback MCP_HTTP_BIND requires MCP_HTTP_BEHIND_TLS_PROXY=true")]
    PublicBindWithoutTlsProxy,
    #[error("HTTP mode requires non-empty MCP_HTTP_ALLOWED_HOSTS and MCP_HTTP_ALLOWED_ORIGINS")]
    EmptyHttpAllowlist,
    #[error("MCP_SCOPES must contain at least one supported scope")]
    EmptyScopes,
    #[error("unsupported scope in MCP_SCOPES: {0}")]
    UnknownScope(String),
}

impl McpConfig {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    pub fn from_lookup(
        mut lookup: impl FnMut(&str) -> Option<String>,
    ) -> Result<Self, ConfigError> {
        let transport_value = lookup("MCP_TRANSPORT").unwrap_or_else(|| "stdio".into());
        let transport = match transport_value.trim().to_ascii_lowercase().as_str() {
            "stdio" => TransportMode::Stdio,
            "http" | "streamable-http" => TransportMode::Http,
            _ => return Err(ConfigError::UnknownTransport(transport_value)),
        };

        let configured_scopes = lookup("MCP_SCOPES")
            .unwrap_or_else(|| "maps:read,weather:read,web_search:read,plans:read".into());
        let mut scopes = BTreeSet::new();
        for raw_scope in configured_scopes.split(',') {
            let scope = raw_scope.trim();
            if scope.is_empty() {
                continue;
            }
            scopes.insert(
                ToolScope::parse(scope)
                    .ok_or_else(|| ConfigError::UnknownScope(scope.to_string()))?,
            );
        }
        if scopes.is_empty() {
            return Err(ConfigError::EmptyScopes);
        }

        let http = if transport == TransportMode::Http {
            parse_http_config(&mut lookup)?
        } else {
            default_http_config()
        };

        Ok(Self {
            transport,
            scopes,
            http,
        })
    }
}

fn parse_http_config(
    lookup: &mut impl FnMut(&str) -> Option<String>,
) -> Result<HttpConfig, ConfigError> {
    let bind_value = lookup("MCP_HTTP_BIND").unwrap_or_else(|| "127.0.0.1:8000".into());
    let bind: SocketAddr = bind_value
        .parse()
        .map_err(|_| ConfigError::InvalidBind(bind_value))?;
    let path = lookup("MCP_HTTP_PATH").unwrap_or_else(|| "/mcp".into());
    if !valid_static_path(&path) {
        return Err(ConfigError::InvalidPath);
    }
    let allowed_hosts = comma_separated(
        lookup("MCP_HTTP_ALLOWED_HOSTS").unwrap_or_else(|| "localhost,127.0.0.1,::1".into()),
    );
    let allowed_origins = comma_separated(
        lookup("MCP_HTTP_ALLOWED_ORIGINS")
            .unwrap_or_else(|| "http://localhost:5173,http://127.0.0.1:5173".into()),
    );
    if allowed_hosts.is_empty() || allowed_origins.is_empty() {
        return Err(ConfigError::EmptyHttpAllowlist);
    }
    let behind_tls_proxy = lookup("MCP_HTTP_BEHIND_TLS_PROXY")
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("true"));
    if !bind.ip().is_loopback() && !behind_tls_proxy {
        return Err(ConfigError::PublicBindWithoutTlsProxy);
    }
    Ok(HttpConfig {
        bind,
        path,
        allowed_hosts,
        allowed_origins,
        behind_tls_proxy,
    })
}

fn default_http_config() -> HttpConfig {
    HttpConfig {
        bind: "127.0.0.1:8000".parse().expect("static bind address"),
        path: "/mcp".into(),
        allowed_hosts: vec!["localhost".into(), "127.0.0.1".into(), "::1".into()],
        allowed_origins: vec![
            "http://localhost:5173".into(),
            "http://127.0.0.1:5173".into(),
        ],
        behind_tls_proxy: false,
    }
}

fn valid_static_path(path: &str) -> bool {
    path.starts_with('/')
        && path != "/"
        && path != "/health"
        && path.len() <= 128
        && !path.ends_with('/')
        && path[1..].split('/').all(|segment| {
            !segment.is_empty()
                && segment
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        })
}

fn comma_separated(value: String) -> Vec<String> {
    value
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .collect()
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use application::tool_kernel::catalog::ToolScope;

    use super::{McpConfig, TransportMode};

    fn parse(values: &[(&str, &str)]) -> Result<McpConfig, String> {
        let values = values.iter().copied().collect::<HashMap<_, _>>();
        McpConfig::from_lookup(|key| values.get(key).map(|value| value.to_string()))
            .map_err(|error| error.to_string())
    }

    #[test]
    fn defaults_to_stdio_and_read_only_scopes() {
        let config = parse(&[]).expect("default config");

        assert_eq!(config.transport, TransportMode::Stdio);
        assert_eq!(
            config.scopes.into_iter().collect::<Vec<_>>(),
            [
                ToolScope::MapsRead,
                ToolScope::WeatherRead,
                ToolScope::WebSearchRead,
                ToolScope::PlansRead
            ]
        );
    }

    #[test]
    fn parses_streamable_http_settings() {
        let config = parse(&[
            ("MCP_TRANSPORT", "http"),
            ("MCP_HTTP_BIND", "127.0.0.1:9010"),
            ("MCP_HTTP_PATH", "/custom-mcp"),
            ("MCP_HTTP_ALLOWED_HOSTS", "localhost,127.0.0.1:9010"),
            ("MCP_HTTP_ALLOWED_ORIGINS", "https://travel.example.com"),
        ])
        .expect("http config");

        assert_eq!(config.transport, TransportMode::Http);
        assert_eq!(config.http.bind.to_string(), "127.0.0.1:9010");
        assert_eq!(config.http.path, "/custom-mcp");
        assert_eq!(config.http.allowed_origins, ["https://travel.example.com"]);
    }

    #[test]
    fn rejects_unknown_transport_and_invalid_http_path() {
        assert!(parse(&[("MCP_TRANSPORT", "sse")]).is_err());
        assert!(parse(&[("MCP_TRANSPORT", "http"), ("MCP_HTTP_PATH", "mcp")]).is_err());
        assert!(parse(&[("MCP_TRANSPORT", "http"), ("MCP_HTTP_PATH", "/health")]).is_err());
        assert!(parse(&[("MCP_TRANSPORT", "http"), ("MCP_HTTP_PATH", "/mcp/:id")]).is_err());
    }

    #[test]
    fn stdio_ignores_invalid_http_only_settings() {
        let config = parse(&[
            ("MCP_TRANSPORT", "stdio"),
            ("MCP_HTTP_BIND", "not-an-address"),
            ("MCP_HTTP_PATH", "not-a-path"),
        ])
        .expect("stdio config");

        assert_eq!(config.transport, TransportMode::Stdio);
    }

    #[test]
    fn http_requires_allowlists_and_explicit_tls_proxy_for_public_bind() {
        assert!(parse(&[("MCP_TRANSPORT", "http"), ("MCP_HTTP_ALLOWED_ORIGINS", "")]).is_err());
        assert!(parse(&[("MCP_TRANSPORT", "http"), ("MCP_HTTP_BIND", "0.0.0.0:8000")]).is_err());
        assert!(
            parse(&[
                ("MCP_TRANSPORT", "http"),
                ("MCP_HTTP_BIND", "0.0.0.0:8000"),
                ("MCP_HTTP_BEHIND_TLS_PROXY", "true")
            ])
            .is_ok()
        );
    }

    #[test]
    fn scopes_are_trimmed_deduplicated_and_validated() {
        let config = parse(&[(
            "MCP_SCOPES",
            " plans:read, maps:read,plans:read,plans:write ",
        )])
        .expect("scopes");

        assert_eq!(config.scopes.len(), 3);
        assert!(config.scopes.contains(&ToolScope::PlansWrite));
        assert!(parse(&[("MCP_SCOPES", "plans:read,unknown")]).is_err());
        assert!(parse(&[("MCP_SCOPES", " , ")]).is_err());
    }
}
