.DEFAULT_GOAL := help

POSTGRES_COMPOSE := docker compose --env-file apps/api/.env

.PHONY: help install web api worker runner-helper build typecheck db-up db-down db-logs db-generate db-migrate db-validate

help:
	@printf '%s\n' \
		'make install       Install dependencies from both app lockfiles' \
		'make web           Run the Vite frontend' \
		'make api           Run Express and the local Linux runner controller' \
		'make worker        Start the Docker runner, reusing the controller if available' \
		'make runner-helper Run the controller separately without starting the runner' \
		'make build         Build both apps' \
		'make typecheck     Check TypeScript in both apps' \
		'make db-up         Start local PostgreSQL and wait for readiness' \
		'make db-down       Stop PostgreSQL and keep its data volume' \
		'make db-logs       Follow PostgreSQL logs' \
		'make db-generate   Regenerate the API Prisma client' \
		'make db-migrate    Apply versioned database migrations' \
		'make db-validate   Validate the Prisma schema'

install:
	npm --prefix apps/web ci
	npm --prefix apps/api ci

web:
	npm --prefix apps/web run dev

api:
	npm --prefix apps/api run dev

worker:
	npm --prefix apps/api run runner -- --start

runner-helper:
	npm --prefix apps/api run runner

build:
	npm --prefix apps/web run build
	npm --prefix apps/api run build

typecheck:
	npm --prefix apps/web run typecheck
	npm --prefix apps/api run typecheck

db-up:
	$(POSTGRES_COMPOSE) up -d --wait postgres

db-down:
	$(POSTGRES_COMPOSE) down

db-logs:
	$(POSTGRES_COMPOSE) logs --follow postgres

db-generate:
	npm --prefix apps/api run prisma:generate

db-migrate:
	npm --prefix apps/api run prisma:migrate

db-validate:
	npm --prefix apps/api run prisma:validate
