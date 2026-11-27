# reading-list-api

A small API for saving links and marking them read. Built to practise the same tools `piggy-backend` uses: Hono for routing, zod for input checks, Drizzle ORM over Postgres, and a Cloudflare Worker connected to Postgres through Hyperdrive.

## Endpoints

Caller identity is the `x-user-id` header, a uuid. There is no login on purpose, the task is about the data path, not auth.

| Method | Path | What it does | Success |
| --- | --- | --- | --- |
| `GET` | `/api/items` | List the caller's items, newest first | `200` |
| `POST` | `/api/items` | Add an item | `201` |
| `PATCH` | `/api/items/:id` | Mark an item read or unread | `200` |
| `DELETE` | `/api/items/:id` | Remove an item | `204` |
| `GET` | `/health` | Liveness check | `200` |

Errors are JSON and always the same shape:

```json
{ "error": { "code": "duplicate_url", "message": "This url is already in your reading list" } }
```

| Status | When |
| --- | --- |
| `400` | Body or id fails validation. `issues` lists the zod problems |
| `401` | `x-user-id` missing or not a uuid |
| `404` | Another user's item, an unknown item, or an unknown user |
| `409` | The same `url` is already saved for this user |

## Local setup

Requires Bun, Docker, and a Cloudflare account only for deploying.

```bash
# 1. Postgres in Docker, on 5433 so it does not collide with a local 5432
docker run -d --name reading-list-pg \
  -e POSTGRES_USER=reading -e POSTGRES_PASSWORD=reading -e POSTGRES_DB=reading_list \
  -p 5433:5432 postgres:16-alpine

# 2. Local values. The file is gitignored
cp .dev.vars.example .dev.vars

# 3. Install and migrate
bun install
bun run db:migrate

# 4. Two users to call the API with
bun run db:seed

# 5. Start the Worker on http://localhost:8787
bun run dev
```

`bun run dev` reads `.dev.vars` and passes the connection string to Wrangler as `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE`, which is how Hyperdrive finds Postgres locally. No database URL is ever written into `wrangler.toml`.

## curl examples

```bash
BASE=http://localhost:8787

# Replace with the ids printed by `bun run db:seed`
ADA=00000000-0000-4000-8000-000000000000

# Add an item
curl -s -X POST $BASE/api/items \
  -H 'content-type: application/json' -H "x-user-id: $ADA" \
  -d '{"url":"https://hono.dev/docs","title":"Hono docs"}'

# List items
curl -s $BASE/api/items -H "x-user-id: $ADA"

# Mark read
curl -s -X PATCH $BASE/api/items/<item-id> \
  -H 'content-type: application/json' -H "x-user-id: $ADA" \
  -d '{"is_read":true}'

# Delete
curl -s -X DELETE $BASE/api/items/<item-id> -H "x-user-id: $ADA"

# Duplicate url -> 409
curl -s -X POST $BASE/api/items \
  -H 'content-type: application/json' -H "x-user-id: $ADA" \
  -d '{"url":"https://hono.dev/docs","title":"Again"}'

# Invalid body -> 400
curl -s -X POST $BASE/api/items \
  -H 'content-type: application/json' -H "x-user-id: $ADA" \
  -d '{"url":"not-a-url","title":""}'

# Another user's item -> 404
curl -s -X PATCH $BASE/api/items/<item-id> \
  -H 'content-type: application/json' -H "x-user-id: $GRACE" \
  -d '{"is_read":true}'
```

## Tests

Tests run against a separate database, `reading_list_test`, which they migrate themselves.

```bash
psql postgresql://reading:reading@localhost:5433/postgres -c 'create database reading_list_test'
bun test
```

19 tests cover the four endpoints, ordering, per-user isolation, duplicate handling, validation failures and the unknown route.

## Migrations

Drizzle generates the SQL, and the files are committed under `drizzle/`.

```bash
bun run db:generate   # after changing src/db/schema.ts
bun run db:migrate    # applies pending migrations
bun run db:reset      # drops the public schema, then migrate again
```

Rebuilding from empty is part of the acceptance criteria, so `db:reset` followed by `db:migrate` must produce both tables with their indexes and foreign key.

## Deploy

The Worker needs a hosted Postgres and a Hyperdrive configuration.

```bash
# 1. Create a database (Neon free tier works) and copy its connection string
# 2. Create the Hyperdrive config
wrangler hyperdrive create reading-list \
  --connection-string="postgresql://user:password@host/db?sslmode=require"

# 3. Put the returned id into wrangler.toml under [[hyperdrive]]
# 4. Apply migrations to the hosted database
DATABASE_URL="postgresql://user:password@host/db?sslmode=require" bun run db:migrate

# 5. Deploy
wrangler deploy
```

The connection string is never stored in the repository. Locally it lives in `.dev.vars`; in CI it comes from GitHub secrets.

## CI

`.github/workflows/deploy.yml` deploys on every push to `main` and on manual dispatch. It needs two repository secrets:

| Secret | Used for |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | `wrangler deploy` |
| `CLOUDFLARE_ACCOUNT_ID` | `wrangler deploy` |

Type checking runs on every pull request.
