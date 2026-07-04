# Glorion

**Plan, pin, and explore.**

Glorion is a map-first travel planning app for building trip plans around real places. It combines itinerary editing, map pins, route connections, weather-aware map overlays, sharing, public discovery, and an AI travel assistant that can search for places and suggest candidate pins before they are saved.

## Features

- Map-based trip planning with points, day grouping, routes, and connections.
- AI assistant for planning, place search, streamed responses, and pending point confirmation.
- Search and add POIs from AMap with point type inference.
- Weather overlays that adapt between city cards, clusters, and point badges.
- Plan sharing, public discovery, ratings, and comments.
- Photo support for itinerary points.
- MCP server surface for agent access to trip planning capabilities.

## Tech Stack

**Frontend**

- React 19
- TypeScript
- Vite
- React Router
- TanStack Query
- Zustand
- AMap JS API
- GSAP
- dnd-kit
- react-markdown

**Backend**

- Rust workspace
- Axum
- SQLx
- PostgreSQL
- Rig for LLM/tool-calling workflows
- AMap Web Service integration
- OpenWeather/Open-Meteo weather providers
- MCP server crate

## Repository Layout

```text
backend/
  crates/
    domain/          Core entities and request models
    application/     Business logic and AI tools
    infrastructure/  Database and provider implementations
    api-server/      HTTP API server
    mcp-server/      MCP server
    migration/       SQL migrations
frontend/
  src/               React application
docs/                Planning and design notes
mockups/             Visual exploration files
Makefile             Local service helpers
```

## Prerequisites

- Node.js and npm
- Rust 1.85+
- PostgreSQL
- AMap keys for map/search/routing
- An OpenAI-compatible or Anthropic-compatible LLM endpoint for AI features

## Configuration

Create local environment files from the examples:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Backend variables:

- `DATABASE_URL`
- `JWT_SECRET`
- `AMAP_WEB_KEY`
- `AMAP_SECURITY_JSCODE`
- `AMAP_WEB_SERVICE_KEY`
- `LLM_PROVIDER`
- `LLM_API_KEY`
- `LLM_BASE_URL`

Frontend variables:

- `VITE_AMAP_JS_KEY`
- `VITE_AMAP_SECURITY_JSCODE`

Model choices are configured in `backend/models.toml`.

## Development

Install frontend dependencies:

```bash
cd frontend
npm install
```

Start both services:

```bash
make start
```

Default local URLs:

- Frontend: `http://127.0.0.1:5173`
- Backend API: `http://127.0.0.1:3000/api/v1`

Useful commands:

```bash
make status
make logs
make restart
make stop
```

Run frontend checks:

```bash
cd frontend
npm run lint
npm run build
npm test
```

Run backend checks:

```bash
cd backend
cargo check
cargo test
```

## AI Workflow

The AI assistant uses Rig tools to search places, list existing points, and propose new map pins. Suggested places are returned as pending points first. The frontend renders them as temporary AI markers with accept and reject actions; points are only persisted after explicit user confirmation.

## License

No license has been specified yet.
