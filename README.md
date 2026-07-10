# Glorion

**Plan, pin, and explore.**

Glorion is a map-first travel planning app for building trip plans around real places. It combines itinerary editing, map pins, route connections, weather-aware map overlays, sharing, public discovery, and an AI travel assistant that can search for places and suggest candidate pins before they are saved.

## Features

- **Map-first planning** — pin places on an AMap canvas, connect them with routes, and organize them into day-by-day itineraries
- **AI travel assistant** — search for places and get candidate pin suggestions powered by configurable LLM backends
- **Public discovery** — browse and explore shared trip plans from other users
- **Drag-and-drop editing** — reorder itinerary items with `@dnd-kit`, inline Markdown notes via `react-markdown`
- **Weather overlays** — map layer with real-time weather data
- **Role-based access** — admin dashboard with system config, user management, and bootstrap-on-first-start
- **Custom LLM models** — users can bring their own API keys; platform provides a per-user daily quota for the default model

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript 6, Vite 8, Zustand, TanStack Query, React Router 7, GSAP, AMap |
| **Backend** | Rust (edition 2024), Axum 0.8, Tokio, SQLx (Postgres), JWT + Argon2 auth |
| **Architecture** | Clean architecture workspace: `domain` → `application` → `infrastructure` → `api-server` |
| **AI** | OpenAI-compatible / Anthropic API format, multi-model config, MCP server crate |
| **Deployment** | Docker Compose, Nginx (frontend), non-root containers |

## Project Structure

```
together/
├── frontend/              # React SPA (Vite)
│   └── src/
│       ├── pages/         # Route-level pages (Plans, Explore, Admin, Settings…)
│       ├── components/    # Shared UI components
│       ├── stores/        # Zustand state stores
│       ├── api/           # API client layer (Axios)
│       └── hooks/         # Custom React hooks
├── backend/
│   ├── crates/
│   │   ├── domain/        # Core entities and value objects
│   │   ├── application/   # Use cases and service interfaces
│   │   ├── infrastructure/# Persistence, external APIs, file storage
│   │   ├── api-server/    # Axum HTTP handlers and middleware
│   │   ├── mcp-server/    # Model Context Protocol server
│   │   └── migration/     # Database migrations (SQLx)
│   └── config.toml        # Default runtime configuration
├── deploy/                # Docker Compose, Nginx, gateway configs
└── Makefile               # Dev server management (start/stop/logs)
```

## Local Development

Prerequisites: Rust 1.88+, Node.js 22+, PostgreSQL, an AMap JS API key, and an LLM API key.

```bash
# Start both backend (port 3000) and frontend (port 5173)
make start

# Check process health
make status

# Tail logs
make logs

# Stop everything
make stop
```

Individual services:

```bash
make start-backend     # backend only
make start-frontend    # frontend only
make backend-logs      # tail backend log
make frontend-logs     # tail frontend log
```

Frontend dev commands:

```bash
cd frontend
npm run dev            # Vite dev server
npm run build          # TypeScript check + production build
npm run test           # Vitest
npm run lint           # oxlint
```

## Configuration

Runtime parameters live in **`config.toml`** (backend working dir; override the path with `CONFIG_PATH`). Precedence is **built-in defaults < `config.toml` < environment variables**, so you can ship a base `config.toml` and override individual values per environment without editing the file. Secrets (`JWT_SECRET`, `API_KEY_SECRET`, `DATABASE_URL`, `LLM_*`, `AMAP_*`) are **not** in `config.toml` — they stay in the environment.

| Section | Keys (default) | Env override |
|---|---|---|
| `[rate_limit]` | `auth_per_sec` (1), `auth_burst` (5), `global_per_sec` (20), `global_burst` (60) | `RATE_LIMIT_AUTH_PER_SEC` / `_AUTH_BURST` / `_GLOBAL_PER_SEC` / `_GLOBAL_BURST` |
| `[ai]` | `daily_limit` (50) | `AI_DAILY_LIMIT` |
| `[uploads]` | `max_files` (9), `max_file_bytes` (5 MiB), `max_body_bytes` (20 MiB) | `UPLOAD_MAX_FILES` / `UPLOAD_MAX_FILE_BYTES` / `UPLOAD_MAX_BODY_BYTES` |
| `[auth]` | `access_token_ttl_secs` (900) | `AUTH_ACCESS_TOKEN_TTL_SECS` |
| `[admin]` | `email`, `display_name` — bootstrap admin account (password from `ADMIN_PASSWORD` env) | *(TOML only)* |
| `[models]` | `default_model`, `api_format`, `[[models.list]]` — **required** | *(TOML only)* |

The Docker image bakes in a default `config.toml` at `/app/config.toml`. To change the base config without rebuilding, mount your own file and set `CONFIG_PATH` to it.

## Deployment

The stack ships as a Docker Compose bundle in `deploy/docker/`:

```bash
cd deploy/docker
docker compose up -d
```

### TLS termination

The stack does **not** handle TLS itself. Terminate TLS in front of the stack using a cloud load balancer, CDN, or reverse proxy (e.g. Caddy, Nginx). The backend emits `Strict-Transport-Security` headers and trusts `X-Forwarded-Proto` from the upstream proxy — make sure your proxy forwards it.

### Rate limiting and client IP

The backend rate limiters key on the client IP taken from `X-Forwarded-For`. The bundled `frontend/nginx.conf` **overwrites** that header with the direct peer (`$remote_addr`) rather than appending to it, so a client cannot spoof `X-Forwarded-For` to get unlimited fresh rate-limit buckets.

If you put a **separate upstream TLS terminator / load balancer in front of this stack**, nginx's `$remote_addr` becomes the LB's IP — so all clients would share one bucket. Configure nginx to trust the LB and recover the real client IP:

```nginx
set_real_ip_from <trusted-LB-CIDR>;   # e.g. 10.0.0.0/8
real_ip_header   X-Forwarded-For;
real_ip_recursive on;
```

Only trust XFF from CIDRs you control; never from the open internet.

### AMap key domain whitelist

`VITE_AMAP_JS_KEY` and `VITE_AMAP_SECURITY_JSCODE` are baked into the frontend bundle at build time and are publicly visible. In the [AMap console](https://console.amap.com/), configure a **domain whitelist** for these keys so they cannot be reused on other sites.

### Required environment variables

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | HMAC secret for signing JWTs. **Must be ≥ 32 characters** (backend panics otherwise). Generate: `openssl rand -hex 32` |
| `DATABASE_URL` | PostgreSQL connection string |
| `LLM_BASE_URL` / `LLM_API_KEY` | Default LLM provider endpoint and credentials |
| `AMAP_KEY` / `AMAP_SECURITY_CODE` | AMap Web API and JS API keys |
| `VITE_AMAP_JS_KEY` / `VITE_AMAP_SECURITY_JSCODE` | AMap keys for frontend build |

### Optional tuning variables

| Variable | Default | Purpose |
|---|---|---|
| `AI_DAILY_LIMIT` | `50` | Per-user daily cap on AI calls using the platform's default LLM key |
| `RATE_LIMIT_AUTH_PER_SEC` | `1` | Sustained login/register requests per IP per second |
| `RATE_LIMIT_AUTH_BURST` | `5` | Burst allowance for auth endpoints |
| `RATE_LIMIT_GLOBAL_PER_SEC` | `20` | Global per-IP sustained request rate |
| `RATE_LIMIT_GLOBAL_BURST` | `60` | Burst allowance for global rate |
| `ADMIN_PASSWORD` | — | Bootstrap admin password (used with `[admin]` in config.toml) |
| `RUST_LOG` | `api_server=info,tower_http=info` | Rust tracing filter; raise to `debug` for troubleshooting |

### Upgrading: backend_data volume ownership

Older releases ran the backend container as root. The current image runs as a non-root user. If you are upgrading and already have a `backend_data` Docker volume created by the old root container, the new process may lack write permission. Either recreate the volume (`docker compose down -v && docker compose up -d`) or fix ownership manually:

```bash
docker run --rm -v <project>_backend_data:/data alpine chown -R 1000:1000 /data
```

Replace `<project>` with your Compose project name (usually the directory name).
