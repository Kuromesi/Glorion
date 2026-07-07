use domain::error::DomainError;
use domain::net_guard;
use url::Url;

/// Full SSRF check: string/scheme validation + DNS resolution of the host,
/// rejecting if ANY resolved IP is private/loopback/link-local/etc.
///
/// This lives in the `application` crate (not `domain`) because it needs tokio's
/// async resolver; `domain` stays dependency-light and sync.
pub async fn assert_url_public(raw: &str) -> Result<(), DomainError> {
    net_guard::validate_public_https_url(raw)?; // scheme + literal-IP checks
    let url = Url::parse(raw).map_err(|_| DomainError::Validation("invalid base_url".into()))?;
    let host = url
        .host_str()
        .ok_or_else(|| DomainError::Validation("base_url has no host".into()))?;
    let port = url.port_or_known_default().unwrap_or(443);
    // Only resolve when host is a domain (literals already checked by validate_public_https_url).
    if host.parse::<std::net::IpAddr>().is_ok() {
        return Ok(());
    }
    let addrs = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| DomainError::Validation("base_url host does not resolve".into()))?;
    let mut saw = false;
    for a in addrs {
        saw = true;
        net_guard::ensure_public_ip(a.ip())?;
    }
    if !saw {
        return Err(DomainError::Validation(
            "base_url host does not resolve".into(),
        ));
    }
    Ok(())
}
