use crate::error::DomainError;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use url::{Host, Url};

/// Validate a user-supplied outbound base URL to prevent SSRF.
/// Only public https endpoints are permitted.
pub fn validate_public_https_url(raw: &str) -> Result<(), DomainError> {
    let url = Url::parse(raw)
        .map_err(|_| DomainError::Validation("invalid base_url".into()))?;

    if url.scheme() != "https" {
        return Err(DomainError::Validation("base_url must use https".into()));
    }

    match url.host() {
        Some(Host::Ipv4(ip)) => reject_private_v4(ip)?,
        Some(Host::Ipv6(ip)) => reject_private_v6(ip)?,
        Some(Host::Domain(name)) => {
            // A domain literal that is actually an IP, or localhost.
            if name.eq_ignore_ascii_case("localhost") {
                return Err(DomainError::Validation("base_url host not allowed".into()));
            }
            if let Ok(ip) = name.parse::<IpAddr>() {
                match ip {
                    IpAddr::V4(v4) => reject_private_v4(v4)?,
                    IpAddr::V6(v6) => reject_private_v6(v6)?,
                }
            }
        }
        None => return Err(DomainError::Validation("base_url has no host".into())),
    }
    Ok(())
}

fn reject_private_v4(ip: Ipv4Addr) -> Result<(), DomainError> {
    if ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_documentation()
        // 169.254.169.254 is link_local, already covered.
    {
        return Err(DomainError::Validation("base_url host not allowed".into()));
    }
    Ok(())
}

fn reject_private_v6(ip: Ipv6Addr) -> Result<(), DomainError> {
    let is_ula = (ip.segments()[0] & 0xfe00) == 0xfc00; // fc00::/7
    let is_link_local = (ip.segments()[0] & 0xffc0) == 0xfe80; // fe80::/10
    if ip.is_loopback() || ip.is_unspecified() || is_ula || is_link_local {
        return Err(DomainError::Validation("base_url host not allowed".into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_public_https() {
        assert!(validate_public_https_url("https://api.openai.com/v1").is_ok());
        assert!(validate_public_https_url("https://api.anthropic.com").is_ok());
    }

    #[test]
    fn rejects_non_https() {
        assert!(validate_public_https_url("http://api.openai.com").is_err());
        assert!(validate_public_https_url("ftp://x.com").is_err());
    }

    #[test]
    fn rejects_loopback_and_localhost() {
        assert!(validate_public_https_url("https://127.0.0.1/v1").is_err());
        assert!(validate_public_https_url("https://localhost/v1").is_err());
        assert!(validate_public_https_url("https://[::1]/v1").is_err());
    }

    #[test]
    fn rejects_private_and_metadata() {
        assert!(validate_public_https_url("https://10.0.0.5/v1").is_err());
        assert!(validate_public_https_url("https://192.168.1.1/v1").is_err());
        assert!(validate_public_https_url("https://169.254.169.254/latest").is_err());
        assert!(validate_public_https_url("https://172.16.0.1/v1").is_err());
    }

    #[test]
    fn rejects_garbage() {
        assert!(validate_public_https_url("not a url").is_err());
        assert!(validate_public_https_url("https://").is_err());
    }
}
