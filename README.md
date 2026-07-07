# Glorion

**Plan, pin, and explore.**

Glorion is a map-first travel planning app for building trip plans around real places. It combines itinerary editing, map pins, route connections, weather-aware map overlays, sharing, public discovery, and an AI travel assistant that can search for places and suggest candidate pins before they are saved.

## Security / Production

### TLS termination

The stack does **not** handle TLS itself. Terminate TLS in front of the stack using a cloud load balancer, CDN, or reverse proxy (e.g. Caddy, Nginx). The backend emits `Strict-Transport-Security` headers and trusts `X-Forwarded-Proto` from the upstream proxy — make sure your proxy forwards it.

### AMap key domain whitelist

`VITE_AMAP_JS_KEY` and `VITE_AMAP_SECURITY_JSCODE` are baked into the frontend bundle at build time and are publicly visible to anyone who loads the page. In the [AMap console](https://console.amap.com/), configure a **domain whitelist** for these keys so they cannot be reused on other sites.

### Security environment variables

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SECRET` | *(required)* | HMAC secret for signing JWTs. **Must be ≥ 32 characters**; the backend panics at startup otherwise. Generate with `openssl rand -hex 32`. |
| `AI_DAILY_LIMIT` | `50` | Per-user daily cap on AI calls that use the platform's default LLM key. Users with their own custom-model key are exempt. |
| `RATE_LIMIT_AUTH_PER_SEC` | `1` | Sustained login/register requests allowed per IP per second. |
| `RATE_LIMIT_AUTH_BURST` | `5` | Burst allowance above the sustained rate for auth endpoints. |
| `RATE_LIMIT_GLOBAL_PER_SEC` | `20` | Global per-IP sustained request rate for all other endpoints. |
| `RATE_LIMIT_GLOBAL_BURST` | `60` | Burst allowance above the sustained global rate. |
| `RUST_LOG` | `api_server=info,tower_http=info` | Rust tracing filter. Raise to `debug` for troubleshooting; keep at `info` in production. |

### Upgrading: backend_data volume ownership

Older releases ran the backend container as root. The current image runs as a non-root user. If you are upgrading and already have a `backend_data` Docker volume created by the old root container, the new process may lack write permission. Either recreate the volume (`docker compose down -v && docker compose up -d`) or fix ownership manually:

```bash
docker run --rm -v <project>_backend_data:/data alpine chown -R 1000:1000 /data
```

Replace `<project>` with your Compose project name (usually the directory name).
