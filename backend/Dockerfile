# syntax=docker/dockerfile:1

# --- Stage 1: Build ---
FROM rust:1.97-bookworm AS builder

WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    libssl-dev \
    && rm -rf /var/lib/apt/lists/*

COPY . .

# SQLX_OFFLINE=true requires .sqlx/ data — run `cargo sqlx prepare` locally before building
RUN SQLX_OFFLINE=true cargo build --release -p api-server \
    && strip target/release/api-server

# --- Stage 2: Runtime ---
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /build/target/release/api-server /app/api-server
# Default runtime config. Override at deploy time by mounting your own file and
# setting CONFIG_PATH, or override individual values via env vars.
COPY --from=builder /build/config.toml               /app/config.toml

# Uploaded files land in ./data/uploads (i.e. /app/data); mount a volume there to persist them.
RUN mkdir -p /app/data/uploads \
    && groupadd --system app && useradd --system --gid app --home /app app \
    && chown -R app:app /app

USER app

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
    CMD curl -fsS http://localhost:3000/health || exit 1

CMD ["/app/api-server"]
