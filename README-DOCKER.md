# Write Outreach — Docker setup and local runbook

## What is included

- NestJS HTTP API on port `3000`.
- MySQL 8 database with a persistent named volume.
- Automatic creation of the two required tables when the API starts.
- Gemini provider configured through environment variables.
- Health endpoint: `GET http://localhost:3000/health`.

## 1. Prerequisites on Windows

1. Install Docker Desktop for Windows.
2. Start Docker Desktop and wait until it says the engine is running.
3. Use the Linux/WSL2 container engine (the Dockerfile is based on `node:20-alpine`).
4. Open PowerShell and check:

```powershell
docker --version
docker info
docker context ls
docker run --rm hello-world
```

`docker --version` checks only the CLI. `docker info` and `hello-world` confirm that the Docker Engine is running and can pull/run an image.

If `docker info` reports that it cannot connect to the daemon, start/restart Docker Desktop first. If image pulls fail with DNS errors, check VPN/proxy settings and Docker Desktop's network/proxy configuration before changing Windows DNS settings.

## 2. Configure environment

From the project root, copy the sample file:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set unique strong values for `DB_PASSWORD` and `MYSQL_ROOT_PASSWORD`, and add a valid Google AI Studio key as `GEMINI_API_KEY`. Do not commit `.env` or share it. If a real key was included in an earlier ZIP or Git commit, rotate it.

## 3. Build and start

Run these commands from the folder containing `Dockerfile` and `docker-compose.yml`:

```powershell
docker compose config
docker compose build --no-cache
docker compose up -d
docker compose ps
```

The first build downloads the Node and MySQL images and installs the Node dependencies. An internet connection is required for those first downloads. Compose waits for MySQL's health check before starting the API.

## 4. Verify

```powershell
Invoke-RestMethod http://localhost:3000/health
docker compose logs -f app
docker compose logs -f db
```

Expected health response:

```json
{"status":"ok","service":"write-outreach"}
```

## 5. Test generation

```powershell
$body = @{
  leadName = "Aarav"
  company = "Acme Systems"
  role = "Head of Operations"
  valueProposition = "We help operations teams reduce repetitive manual work."
  tone = "Professional & Direct"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://localhost:3000/api/write-outreach/generate `
  -Headers @{ "x-user-id" = "local-test-user" } `
  -ContentType "application/json" `
  -Body $body
```

Use the returned `generationId` for the refine, adjust-tone, history-detail, select-channel, and export endpoints. The `x-user-id` header is a development/testing identifier, not authentication. Do not expose this API publicly until it is connected to the application's real authentication/authorization middleware.

## 6. Useful Docker commands

```powershell
# Stop containers; preserve database data
docker compose down

# Stop containers and DELETE the database volume (destructive)
docker compose down -v

# Rebuild after changing source code
docker compose up -d --build

# Follow application logs
docker compose logs -f app

# Open a MySQL shell
docker compose exec db mysql -u writeoutreach -p writeoutreach
```

`db_data` is a named volume, so ordinary `docker compose down` does not delete saved generations. `docker compose down -v` permanently deletes that local database data.

## 7. Run without Docker (optional)

Install Node.js 20+, copy `.env.example` to `.env`, point `DB_HOST` to a reachable MySQL 8 instance, then run:

```powershell
npm install
npm run build
npm run start:dev
```

## Current limitations

- There is no real authentication module in this utility. The `x-user-id` header is only a development-level partition key and can be spoofed.
- Gemini calls require a valid API key, network access, and a model available to that key/project.
- The project does not include automated end-to-end tests against a live Gemini account and MySQL server. Verify those integrations in your own environment before production use.
