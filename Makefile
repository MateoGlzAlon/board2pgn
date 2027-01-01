# Makefile for setting up and running Board2PGN locally.
# Run `make` (or `make help`) to list the available targets.

COMPOSE    := docker compose

# Ports on this computer. Change them if they are taken, e.g. `make provision HTTP_PORT=8081 HTTPS_PORT=8444`.
HTTP_PORT  ?= 8080
HTTPS_PORT ?= 8443
# Address that phones on the same network use, found automatically on macOS and Linux.
LAN_IP     ?= $(shell ipconfig getifaddr "$$(route -n get default 2>/dev/null | awk '/interface:/ {print $$2}')" 2>/dev/null || hostname -I 2>/dev/null | awk '{print $$1}')
export HTTP_PORT HTTPS_PORT LAN_IP

# Extra options for the evaluation, e.g. `make evaluate ARGS="--help"`.
ARGS       ?=

.DEFAULT_GOAL := help
.PHONY: help check setup install dev test evaluate clean \
        build provision deprovision logs

help: ## Show this help
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "} {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

## --- Setup ------------------------------------------------------------------

check: ## Verify prerequisites (Node.js 22+, npm, ffmpeg, Docker Compose) are installed
	@command -v node   >/dev/null || { echo "missing: node (need 22+)"; exit 1; }
	@node -e 'process.exit(parseInt(process.versions.node) < 22 ? 1 : 0)' || { echo "too old: node $$(node -v) (need 22+)"; exit 1; }
	@command -v npm    >/dev/null || { echo "missing: npm"; exit 1; }
	@command -v ffmpeg >/dev/null || { echo "missing: ffmpeg"; exit 1; }
	@command -v docker >/dev/null || { echo "missing: docker"; exit 1; }
	@docker compose version >/dev/null 2>&1 || { echo "missing: docker compose plugin"; exit 1; }
	@echo "All prerequisites found."

setup: check install build ## Check prerequisites, install dependencies and build the Docker image

install: ## Install the exact npm dependencies from package-lock.json
	npm ci

## --- Development ------------------------------------------------------------

dev: ## Run the app with live reload at http://localhost:5173 (Ctrl-C to stop)
	npm run dev

test: ## Run the tests
	npm test

evaluate: ## Measure the move detector on the sample videos (ARGS="--help" lists the options)
	node tools/measure/evaluate.js $(ARGS)

clean: ## Remove the build output
	rm -rf dist

## --- Docker (docker-compose.yml) --------------------------------------------

build: ## Build the Docker image
	$(COMPOSE) build

provision: ## Build and start the app in Docker (detached) and wait until it is healthy
	VITE_DEPROVISIONED=$$(cat .deprovisioned 2>/dev/null) $(COMPOSE) up -d --build --wait --remove-orphans
	@echo "This computer: http://localhost:$(HTTP_PORT)"
	@echo "Phone on the same network: https://$(or $(LAN_IP),<address of this computer>):$(HTTPS_PORT) (accept the certificate warning)"

deprovision: ## Stop the app, remove its containers and network, and forget the saved games
	$(COMPOSE) down --remove-orphans -v
	@date +%s > .deprovisioned # the games are in the browser: the app deletes them when it is opened after the next provision

logs: ## Follow the logs of the app (Ctrl-C to stop)
	$(COMPOSE) logs -f
