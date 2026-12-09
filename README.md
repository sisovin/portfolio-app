# Personal Portfolio v0.3.5

**M3.5 local-first CMS acceptance candidate, stacked on the M3.3 consolidated release.** The portfolio uses Next.js, TypeScript, Tailwind CSS, NestJS and SQLite. See [M3.5 validation](M3.5-VALIDATION.md) for CMS, media, publishing, recovery and local acceptance scope; [M3.3 validation](M3.3-VALIDATION.md) remains the historical consolidation record.

## Setup on Windows 11

Requirements: Node.js 22.16+ (supported Node LTS recommended), npm registry access, Python with Playwright for acceptance. The API uses the built-in experimental `node:sqlite` and the `sharp` native image library. Install platform-specific optional dependencies normally; do not omit optional dependencies or ignore install scripts.

Extract into a new directory and open `portfolio-app` in PowerShell. Do not overwrite a working installation. For new data only:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
notepad apps/api/.env
```

Set your unique ADMIN_EMAIL and ADMIN_PASSWORD (12–128 characters); retain APP_ORIGIN=http://localhost:3000 for local development. For existing data, see recovery below. Do not reuse the example password. The API uses same-origin session cookies, backend RBAC and origin validation.

```powershell
node -v
npm -v
npm ping
npm ci
python -m pip install playwright
python -m playwright install chromium
powershell -ExecutionPolicy Bypass -File scripts/accept-local.ps1
```

Keep the committed package-lock.json. The acceptance runner uses isolated temporary data and ports 3100/4100. It checks release versions, types, authentication, the CMS, the production build, live browser workflows, SQLite backup and recovery, and the dependency audit. Review visual parity and the outstanding operational acceptance gates before promoting the release.

`npm run dev` starts the configured app at http://localhost:3000. The admin portal is at `/admin/login` and the user portal is at `/user/login`. Registration is at `/user/register` and requires email verification. The API health endpoint at `/api/health` reports the installed API package version.

See [M3 authentication setup](M3-README.md) for transactional email and OAuth configuration, and [M3.1 recovery](M3.1-README.md) for recovering an existing administrator. See [cloud deployment](DEPLOYMENT.md) for Vercel, Render, persistent SQLite, health checks and rollback.

## CMS integrity and media policy

Markdown editor and preview remain bounded to 30,000 characters; raw HTML is escaped by React, unsafe URL schemes rejected. Draft edits remain separate from existing published versions. Submit and approve before publication; stale or noninteger revisions rejected on edit, transition and delete. Deletion requires an exact current revision in the DELETE JSON body and prior unpublishing. Failed publication (including slug collision) is transactional. Unpublishing/deleting removes the project from featured selections. One admin can still submit and approve; history tracks actions only. Homepage/profile changes apply immediately.

PNG, JPEG, WebP only: canonical base64, maximum 2 MiB input AND output, 16 million pixels, maximum dimension 8192, animation rejected when decoder reports multiple pages, maximum two concurrent decodes per API process, and 100 MiB total stored quota. Sharp decodes and re-encodes, auto-orients and strips metadata by default. IDs hash normalized bytes. Admin previews are allowed; anonymous media requests are permitted only when a URL is referenced by published item image/body or public profile data. Reference matching is conservative substring matching; this is not a document classification or secret-storage system. Published content can be copied and previously downloaded images cannot be recalled. Never upload confidential material. Legacy M2 BLOBs keep their IDs and original data; legacy images are sanitized on delivery or return 404 if invalid. Replace invalid legacy files manually via the media library. No malware scanning, distributed resource limits, exhaustive decoder attack testing, or independent review roles are provided. Native dependency audit remains mandatory.

## Backup, migration and recovery

Stop frontend and API services before operator backup or restore. Use the actual DATABASE_PATH from the old API configuration, resolving relative paths from apps/api. The helper creates a consistent SQLite backup (including committed WAL content) and refuses any existing destination or sidecar. It does not overwrite your data. Back up `.env` files separately to a protected location; backups contain credential hashes, sessions and contact data, so restrict access and store encrypted where appropriate.

```powershell
# Run from the new portfolio-app root; replace example paths with your actual paths.
node scripts/backup-db.mjs "C:/Projects/old/apps/api/data/portfolio.sqlite" "C:/Backups/portfolio-before-m33.sqlite"
node scripts/backup-db.mjs "C:/Backups/portfolio-before-m33.sqlite" "C:/Projects/new/apps/api/data/portfolio.sqlite"
node scripts/verify-db-copy.mjs "C:/Projects/old/apps/api/data/portfolio.sqlite" "C:/Projects/new/apps/api/data/portfolio.sqlite"
```

Run the comparison before starting the restored API so both databases are at the same point in time. The comparison checks SQLite integrity, foreign keys, schema and row equality without printing row contents. Then point `DATABASE_PATH` to the new copy and start the API. Verify representative accounts, published and pending entries, media, homepage, bookmarks, messages and sessions through the application.

For rollback, stop services and restore the pre-upgrade backup to a fresh file. Configure the previous application to use that file. The snapshot contains only changes committed by the time it was taken. Review which sessions should be revoked before resuming service.
