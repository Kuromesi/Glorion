---
name: local-dev-testing
description: How to run and manually test the 同行 (together) travel-planning app locally — dev servers, ports, and the shared test account. Use when starting the app, logging in for browser/E2E testing, or verifying a change in the running app.
---

# Local dev & testing

## Servers & ports
- **Backend** (`api-server`): binds `0.0.0.0:3000`. Run from `backend/` (it reads `backend/.env`): `cargo run -p api-server`, or run the built binary `./target/debug/api-server`. Applies migrations on startup.
- **Frontend** (Vite): `http://localhost:5173`. Vite proxies `/api/*` to `http://localhost:3000` (see `frontend/vite.config.*`).
- **Postgres**: `localhost:5432`, db `together` (see `DATABASE_URL` in `backend/.env`).

A dev supervisor may auto-restart `api-server` when it exits, so after a code change: rebuild (`cargo build -p api-server`) and, if no supervisor picks it up, restart the process yourself. Confirm the running binary is newer than your build: compare `stat -f %Sm target/debug/api-server` against the process start time.

## Test account
- Email: `test@test.com`
- Password: `test123456`
- Nickname: 测试用户

(Documented in `DESIGN.md`. This is a throwaway local account — real secrets live in the gitignored `backend/.env`.)

## Notes for browser/E2E testing
- Auth token is stored in `localStorage` under `access_token`; a 401 clears it and redirects to `/login`.
- Login page is `/login`; toggle to register with 「没有账号？注册」.
- The AI edit assistant is one conversation **per plan** (`conv_type: edit_assist`), persisted server-side. Conversation history is reloaded on refresh via `GET /ai/conversations/{id}`.
- Triggering the assistant requires a working `LLM_API_KEY` / `LLM_BASE_URL` in `backend/.env`. A vague request like 「帮我规划一下云南行程」 usually makes the agent call `ask_user` (option buttons).
