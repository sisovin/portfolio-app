# M3.3 v0.3.3 — Cloud deployment and operations

This release candidate keeps the frontend and API as separate deployable services:

- **Vercel:** Next.js visitor and account frontend.
- **Render Web Service:** NestJS API container.
- **Render persistent disk:** single-instance SQLite database and CMS media BLOBs.
- **GitHub Actions:** Windows/Linux application CI plus Linux container acceptance.

No hosting resource is created by committing these files. The operator must review the provider plan, connect the repository, enter secrets, migrate the database and explicitly deploy.

## 1. Vercel frontend

Create or update the Vercel project for this repository:

| Setting | Value |
| --- | --- |
| Framework preset | Next.js |
| Root Directory | `apps/web` |
| Include source files outside Root Directory | Enabled |
| Install Command | Defined in `apps/web/vercel.json` |
| Build Command | Defined in `apps/web/vercel.json` |
| Output Directory | Next.js default (`.next`) |
| Production Branch | `main`, after PR #5 is approved and merged |

The root npm workspace lockfile is used. The configured install command runs `npm ci` from the repository root; the build command runs only the web workspace.

Set `API_ORIGIN` in Vercel for **Production, Preview and Development** as appropriate. It must be the public HTTPS origin of the deployed NestJS API, for example `https://portfolio-api.example.com`. Do not include `/api`, credentials, a path or a trailing path component.

- Production must point to the production API.
- Preview should point to an isolated staging API and database, not the production database.
- The variable is server-side only. Do not prefix it with `NEXT_PUBLIC_`.
- Next.js rewrites `/api/*` to the API origin. Browser requests remain same-origin, allowing the HTTP-only session cookie to be set on the frontend host.

The Next.js config fails the Vercel build if `API_ORIGIN` is missing, malformed or not HTTPS. Local development retains the loopback API default.

## 2. NestJS API on Render

The repository includes `render.yaml` and `apps/api/Dockerfile`.

The Blueprint defines:
- One Docker web service in Singapore.
- A paid Starter plan because persistent disks are not available on Render's free web-service plan.
- One instance only, required for this SQLite deployment.
- A 1 GiB persistent disk mounted at `/var/data`.
- `DATABASE_PATH=/var/data/portfolio.sqlite`.
- HTTPS cookie policy and a generated audit salt.
- HTTP readiness probe at `/api/health`.
- Automatic deployment disabled; deploy manually after reviewing the candidate.

Review current Render pricing and persistent-disk terms before creating the service. A disk-backed Render service cannot be horizontally scaled across multiple instances. Render disk deployments also have a short service interruption during instance replacement; this is an explicit trade-off for SQLite file integrity.

### Required operator-supplied values

Set `APP_ORIGIN` to the exact HTTPS Vercel production origin (no trailing slash), for example `https://portfolio.example.com` or the actual `*.vercel.app` host.

Set `AUTH_AUDIT_SALT` to a unique random secret of at least 32 characters. Keep it stable across restarts and deployments; changing it changes the pseudonymous IP hashes stored for new audit events.

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` only if the persistent database is being initialized as a new empty database. For a restored existing database, the administrator already exists and the bootstrap password is not needed. Remove `ADMIN_PASSWORD` after first-time bootstrap.

Configure Resend sender credentials and OAuth client credentials only when the live provider integrations are ready. Never commit secrets or put them in Vercel browser-visible variables.

### OAuth callback registration

The provider callback URLs use the frontend origin because the frontend rewrites the API paths:

- `https://YOUR-FRONTEND-ORIGIN/api/auth/oauth/google/callback`
- `https://YOUR-FRONTEND-ORIGIN/api/auth/oauth/github/callback`

Register the exact URLs in Google and GitHub developer settings. Also verify the Resend sender/domain before enabling email verification and password recovery in production.

## 3. SQLite migration and persistent storage

Do not assume the new Render disk contains the local Windows database. A newly created disk is empty.

Before production cutover:

1. Record the current local `DATABASE_PATH` and stop the local API before taking the release backup.
2. Create a new protected backup using the documented `scripts/backup-db.mjs` helper. Keep the original source database untouched.
3. Verify the backup using `scripts/verify-db-copy.mjs` before migration.
4. Create the Render service and persistent disk only after the operator approves the provider plan and environment.
5. Transfer the verified database backup to the mounted `/var/data/portfolio.sqlite` location using an operator-controlled secure transfer procedure while the service is stopped.
6. Ensure the database file and any SQLite sidecars are owned by the API runtime user. The container entrypoint corrects ownership on startup.
7. Start the API and verify `/api/health`, portfolio data, administrator record, published and draft content, CMS media, bookmarks and messages.
8. Do not point the production Vercel frontend at the API until the database and authentication checks pass.

The application stores media as SQLite BLOBs; the database backup therefore includes the media library. Keep backups encrypted and access-controlled because they contain account hashes, sessions and contact messages.

Render persistent disks preserve data across deploys and restarts but are attached to one service instance. Render provides disk snapshots subject to the provider's retention and plan limits; snapshots are not a substitute for an independently stored application backup. Establish and test a separate backup schedule before treating the service as production-ready.

## 4. Health and acceptance probes

The API exposes `GET /api/health`. It executes a database query and returns the API release version:

```json
{"status":"ok","version":"0.3.3"}
```

Acceptance sequence:

1. API health responds with HTTP 200 and version 0.3.3.
2. `/api/public/portfolio` returns the migrated profile and published content.
3. Vercel homepage and project pages render.
4. All five built-in project categories and published custom categories filter correctly.
5. Admin and user sign-in use the intended portal and role checks.
6. The session cookie is HTTP-only, Secure, SameSite=Lax and scoped to `/`.
7. Password login confirms Argon2id hashes; legacy scrypt hashes upgrade only after successful login.
8. CMS draft, review, publish, unpublish and delete transitions preserve workflow integrity.
9. Media upload, retrieval and authorization work after restart.
10. Restart and redeploy the API, then verify the same database rows and media remain present.
11. Exercise live Google OAuth, GitHub OAuth, Resend verification and password recovery over the production HTTPS origin.
12. Test rollback using a verified pre-release database backup in a non-production environment.

Never use the production database for destructive acceptance tests.

## 5. Rollback

- Keep the last known-good Vercel deployment available for instant frontend rollback.
- Keep the last known-good API image/revision and environment values recorded.
- Before schema-changing releases, stop writes and take a consistent SQLite backup.
- To roll back database state, stop the API and restore the verified pre-release database copy to the persistent disk; do not overwrite the only backup.
- Restart the matching prior API version and point the frontend to its compatible API.
- Verify health, login, content, media and audit records before reopening traffic.

Because this is SQLite on one attached disk, do not run multiple API instances against the same file. If horizontal scaling or zero-downtime database deployments become requirements, migrate to managed PostgreSQL before scaling.

## 6. Current release boundary

PR #5 is a draft release candidate. This configuration is preparatory: no Vercel environment variable, Render service, persistent disk, DNS record, production database or provider credential is changed by GitHub commits. Do not merge or deploy until the operator has reviewed the plan, transferred the database safely and approved the production cutover.
