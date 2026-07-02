SHELL := /bin/bash

BACKEND_PORT ?= 3000
FRONTEND_PORT ?= 5173

DEV_DIR := .dev
LOG_DIR := $(DEV_DIR)/logs
PID_DIR := $(DEV_DIR)/pids
BACKEND_LOG := $(LOG_DIR)/backend.log
FRONTEND_LOG := $(LOG_DIR)/frontend.log
BACKEND_PID := $(PID_DIR)/backend.pid
FRONTEND_PID := $(PID_DIR)/frontend.pid

LAUNCH_AGENT_LABEL := com.kuromesi.together.api-server
LAUNCH_AGENT_PLIST := $(HOME)/Library/LaunchAgents/$(LAUNCH_AGENT_LABEL).plist
FRONTEND_LAUNCH_AGENT_LABEL := com.kuromesi.together.frontend
FRONTEND_LAUNCH_AGENT_PLIST := $(HOME)/Library/LaunchAgents/$(FRONTEND_LAUNCH_AGENT_LABEL).plist

.PHONY: help start stop restart status logs start-backend stop-backend restart-backend backend-logs start-frontend stop-frontend restart-frontend frontend-logs check dirs

help:
	@echo "Usage:"
	@echo "  make start             Start backend and frontend in background"
	@echo "  make stop              Stop backend and frontend"
	@echo "  make restart           Restart backend and frontend"
	@echo "  make status            Show listening processes and health checks"
	@echo "  make logs              Tail backend and frontend logs"
	@echo ""
	@echo "Individual services:"
	@echo "  make start-backend     Start backend on port $(BACKEND_PORT)"
	@echo "  make stop-backend      Stop backend on port $(BACKEND_PORT)"
	@echo "  make backend-logs      Tail backend log"
	@echo "  make start-frontend    Start frontend on port $(FRONTEND_PORT)"
	@echo "  make stop-frontend     Stop frontend on port $(FRONTEND_PORT)"
	@echo "  make frontend-logs     Tail frontend log"

dirs:
	@mkdir -p "$(LOG_DIR)" "$(PID_DIR)"

start: start-backend start-frontend

stop: stop-frontend stop-backend

restart: stop start

start-backend: dirs
	@if lsof -tiTCP:$(BACKEND_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
		echo "Backend already listening on port $(BACKEND_PORT)."; \
	elif [ -f "$(LAUNCH_AGENT_PLIST)" ]; then \
		echo "Starting backend via LaunchAgent on port $(BACKEND_PORT)..."; \
		launchctl bootstrap gui/$$(id -u) "$(LAUNCH_AGENT_PLIST)" >/dev/null 2>&1 || true; \
		launchctl kickstart -k gui/$$(id -u)/$(LAUNCH_AGENT_LABEL) >/dev/null 2>&1 || true; \
		sleep 2; \
		if lsof -tiTCP:$(BACKEND_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
			echo "Backend started. Log: /tmp/together-api-server.log"; \
		else \
			echo "Backend is still starting or failed. Log: /tmp/together-api-server.log"; \
			tail -n 80 /tmp/together-api-server.log 2>/dev/null || true; \
		fi; \
	else \
		echo "Starting backend on port $(BACKEND_PORT)..."; \
		nohup bash -lc 'cd backend && exec cargo run -p api-server' > "$(BACKEND_LOG)" 2>&1 & echo $$! > "$(BACKEND_PID)"; \
		sleep 2; \
		if lsof -tiTCP:$(BACKEND_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
			echo "Backend started. Log: $(BACKEND_LOG)"; \
		else \
			echo "Backend is still starting or failed. Log: $(BACKEND_LOG)"; \
			tail -n 80 "$(BACKEND_LOG)" 2>/dev/null || true; \
		fi; \
	fi

stop-backend:
	@if [ -f "$(LAUNCH_AGENT_PLIST)" ]; then \
		launchctl bootout gui/$$(id -u) "$(LAUNCH_AGENT_PLIST)" >/dev/null 2>&1 || true; \
	fi
	@if [ -f "$(BACKEND_PID)" ]; then \
		kill $$(cat "$(BACKEND_PID)") >/dev/null 2>&1 || true; \
		rm -f "$(BACKEND_PID)"; \
	fi
	@pids=$$(lsof -tiTCP:$(BACKEND_PORT) -sTCP:LISTEN 2>/dev/null || true); \
	if [ -n "$$pids" ]; then \
		echo "Stopping backend process(es): $$pids"; \
		kill $$pids >/dev/null 2>&1 || true; \
		sleep 1; \
		pids=$$(lsof -tiTCP:$(BACKEND_PORT) -sTCP:LISTEN 2>/dev/null || true); \
		if [ -n "$$pids" ]; then kill -9 $$pids >/dev/null 2>&1 || true; fi; \
	else \
		echo "Backend is not listening on port $(BACKEND_PORT)."; \
	fi

restart-backend: stop-backend start-backend

start-frontend: dirs
	@if lsof -tiTCP:$(FRONTEND_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
		echo "Frontend already listening on port $(FRONTEND_PORT)."; \
	elif [ -f "$(FRONTEND_LAUNCH_AGENT_PLIST)" ]; then \
		echo "Starting frontend via LaunchAgent on port $(FRONTEND_PORT)..."; \
		launchctl bootstrap gui/$$(id -u) "$(FRONTEND_LAUNCH_AGENT_PLIST)" >/dev/null 2>&1 || true; \
		launchctl kickstart -k gui/$$(id -u)/$(FRONTEND_LAUNCH_AGENT_LABEL) >/dev/null 2>&1 || true; \
		sleep 2; \
		if lsof -tiTCP:$(FRONTEND_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
			echo "Frontend started. Log: /tmp/together-frontend.log"; \
		else \
			echo "Frontend is still starting or failed. Log: /tmp/together-frontend.log"; \
			tail -n 80 /tmp/together-frontend.log 2>/dev/null || true; \
		fi; \
	else \
		echo "Starting frontend on port $(FRONTEND_PORT)..."; \
		nohup bash -lc 'cd frontend && exec npm run dev -- --host 127.0.0.1 --port $(FRONTEND_PORT)' > "$(FRONTEND_LOG)" 2>&1 & echo $$! > "$(FRONTEND_PID)"; \
		sleep 2; \
		if lsof -tiTCP:$(FRONTEND_PORT) -sTCP:LISTEN >/dev/null 2>&1; then \
			echo "Frontend started. Log: $(FRONTEND_LOG)"; \
		else \
			echo "Frontend is still starting or failed. Log: $(FRONTEND_LOG)"; \
			tail -n 80 "$(FRONTEND_LOG)" 2>/dev/null || true; \
		fi; \
	fi

stop-frontend:
	@if [ -f "$(FRONTEND_LAUNCH_AGENT_PLIST)" ]; then \
		launchctl bootout gui/$$(id -u) "$(FRONTEND_LAUNCH_AGENT_PLIST)" >/dev/null 2>&1 || true; \
	fi
	@if [ -f "$(FRONTEND_PID)" ]; then \
		kill $$(cat "$(FRONTEND_PID)") >/dev/null 2>&1 || true; \
		rm -f "$(FRONTEND_PID)"; \
	fi
	@pids=$$(lsof -tiTCP:$(FRONTEND_PORT) -sTCP:LISTEN 2>/dev/null || true); \
	if [ -n "$$pids" ]; then \
		echo "Stopping frontend process(es): $$pids"; \
		kill $$pids >/dev/null 2>&1 || true; \
		sleep 1; \
		pids=$$(lsof -tiTCP:$(FRONTEND_PORT) -sTCP:LISTEN 2>/dev/null || true); \
		if [ -n "$$pids" ]; then kill -9 $$pids >/dev/null 2>&1 || true; fi; \
	else \
		echo "Frontend is not listening on port $(FRONTEND_PORT)."; \
	fi

restart-frontend: stop-frontend start-frontend

status:
	@echo "Backend port $(BACKEND_PORT):"
	@lsof -nP -iTCP:$(BACKEND_PORT) -sTCP:LISTEN || true
	@echo ""
	@echo "Frontend port $(FRONTEND_PORT):"
	@lsof -nP -iTCP:$(FRONTEND_PORT) -sTCP:LISTEN || true
	@echo ""
	@echo "Backend API check:"
	@curl -sS -i --max-time 5 http://127.0.0.1:$(BACKEND_PORT)/api/v1/plans | sed -n '1,12p' || true
	@echo ""
	@echo "Frontend proxy check:"
	@curl -sS -i --max-time 5 http://127.0.0.1:$(FRONTEND_PORT)/api/v1/plans | sed -n '1,12p' || true

logs:
	@tail -f "$(BACKEND_LOG)" "$(FRONTEND_LOG)"

backend-logs:
	@tail -f "$(BACKEND_LOG)"

frontend-logs:
	@tail -f "$(FRONTEND_LOG)"

check:
	@cd frontend && npm run lint
	@cd frontend && npm run build
