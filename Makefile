.DEFAULT_GOAL := help

POSTGRES_COMPOSE := docker compose --env-file apps/api/.env

.PHONY: help install api build typecheck db-up db-down db-logs db-generate db-migrate db-validate

help:
	@printf '%s\n' \
		'make install       Install API dependencies' \
		'make api           Run the Express backend' \
		'make build         Build the API' \
		'make typecheck     Check API types' \
		'make db-up         Start local PostgreSQL and wait for readiness' \
		'make db-down       Stop PostgreSQL and keep its data volume' \
		'make db-logs       Follow PostgreSQL logs' \
		'make db-generate   Regenerate the API Prisma client' \
		'make db-migrate    Apply versioned database migrations' \
		'make db-validate   Validate the Prisma schema'

install:
	npm --prefix apps/api ci

api:
	npm --prefix apps/api run dev

build:
	npm --prefix apps/api run build

typecheck:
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
