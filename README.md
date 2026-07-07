# Glorion

**Plan, pin, and explore.**

Glorion is a map-first travel planning app for building trip plans around real places. It combines itinerary editing, map pins, route connections, weather-aware map overlays, sharing, public discovery, and an AI travel assistant that can search for places and suggest candidate pins before they are saved.

## Configuration

Runtime parameters live in **`config.toml`** (backend working dir; override the path with `CONFIG_PATH`). Precedence is **built-in defaults < `config.toml` < environment variables**, so you can ship a base `config.toml` and override individual values per environment without editing the file. Secrets (`JWT_SECRET`, `API_KEY_SECRET`, `DATABASE_URL`, `LLM_*`, `AMAP_*`) are **not** in `config.toml` — they stay in the environment.

Sections (all tunable sections are optional and fall back to the defaults shown; `[models]` is required):

| Section | Keys (default) | Env override |
|---|---|---|
| `[rate_limit]` | `auth_per_sec` (1), `auth_burst` (5), `global_per_sec` (20), `global_burst` (60) | `RATE_LIMIT_AUTH_PER_SEC` / `_AUTH_BURST` / `_GLOBAL_PER_SEC` / `_GLOBAL_BURST` |
| `[ai]` | `daily_limit` (50) | `AI_DAILY_LIMIT` |
| `[uploads]` | `max_files` (9), `max_file_bytes` (5 MiB), `max_body_bytes` (20 MiB) | `UPLOAD_MAX_FILES` / `UPLOAD_MAX_FILE_BYTES` / `UPLOAD_MAX_BODY_BYTES` |
| `[auth]` | `access_token_ttl_secs` (900) | `AUTH_ACCESS_TOKEN_TTL_SECS` |
| `[models]` | `default_model`, `api_format`, `[[models.list]]` | *(TOML only)* |

The Docker image bakes in a default `config.toml` at `/app/config.toml`. To change the base config without rebuilding, mount your own file and set `CONFIG_PATH` to it.

## Security / Production

### TLS termination

The stack does **not** handle TLS itself. Terminate TLS in front of the stack using a cloud load balancer, CDN, or reverse proxy (e.g. Caddy, Nginx). The backend emits `Strict-Transport-Security` headers and trusts `X-Forwarded-Proto` from the upstream proxy — make sure your proxy forwards it.

### Rate limiting and client IP

The backend rate limiters key on the client IP taken from `X-Forwarded-For`. The bundled `frontend/nginx.conf` **overwrites** that header with the direct peer (`$remote_addr`) rather than appending to it, so a client cannot spoof `X-Forwarded-For` to get unlimited fresh rate-limit buckets.

If you put a **separate upstream TLS terminator / load balancer in front of this stack**, nginx's `$remote_addr` becomes the LB's IP — so all clients would share one bucket. In that case, configure nginx (inside the `http` or `server` block) to trust the LB and recover the real client IP:

```nginx
set_real_ip_from <trusted-LB-CIDR>;   # e.g. 10.0.0.0/8 — your LB's subnet
real_ip_header   X-Forwarded-For;
real_ip_recursive on;
```

Only trust XFF from CIDRs you control; never from the open internet.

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
