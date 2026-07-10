# syntax=docker/dockerfile:1

# --- Stage 1: Build static assets ---
FROM node:26-bookworm-slim AS builder

WORKDIR /build

ARG VITE_AMAP_JS_KEY=""
ARG VITE_AMAP_SECURITY_JSCODE=""

ENV VITE_AMAP_JS_KEY=$VITE_AMAP_JS_KEY
ENV VITE_AMAP_SECURITY_JSCODE=$VITE_AMAP_SECURITY_JSCODE

COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# --- Stage 2: Nginx ---
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY --from=builder /build/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
