# syntax=docker/dockerfile:1

# --- Stage 1: Build ---
FROM rust:1.85-bookworm AS builder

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
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /build/target/release/api-server /app/api-server
COPY --from=builder /build/models.toml               /app/models.toml

EXPOSE 3000
CMD ["/app/api-server"]
