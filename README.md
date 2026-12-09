# Personal Portfolio M3.6 v0.3.6

**Hardened development candidate; operational acceptance pending.** Retains Next.js, TypeScript, Tailwind CSS, NestJS, SQLite, the warm stone/orange reference UI, public pages and admin/user dashboards. M3.6 focuses on admin/user dashboard acceptance, RBAC/navigation integrity, account/profile management coverage and responsive/auth regression checks, while preserving M3.5 CMS and media hardening. Previous M1.2 and M2 documentation is retained as M1.2-BASELINE.md, M2-BASELINE.md and M2-README.md (historical, not current behavior).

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
npm install
python -m pip install playwright
python -m playwright install chromium
powershell -ExecutionPolicy Bypass -File scripts/accept-local.ps1
```

Keep the generated package-lock.json. Subsequent clean installations should use `npm ci`. Review all acceptance output. The runner uses isolated temporary data and ports 3100/4100; it performs dependency installation, typecheck, security/source/controller/rich-text/image/recovery checks, production build, HTTP smoke tests, backend restart, live Playwright and npm audit. The runner itself and live framework tests remain unexecuted in this environment. A successful runner is necessary but not sufficient: review visual parity and sign off M1.2/M2/M2.1.

After acceptance, `npm run dev` starts the regular configured app. Public site http://localhost:3000; admin login /admin/login; admin dashboard /admin/dashboard; user login /user/login; user registration /user/register; user dashboard /user/dashboard; API health /api/health (version 0.3.6). Other visitor routes remain /about, /projects, /blog, /skills, /experiences and /contact.
The web app proxies `/api/*` through an internal route handler. By default it targets `API_ORIGIN` (or `http://127.0.0.1:4000`) and automatically retries `http://127.0.0.1:4100` for local development fallback.

## CMS integrity and media policy

Markdown editor and preview remain bounded to 30,000 characters; raw HTML is escaped by React, unsafe URL schemes rejected. Draft edits remain separate from existing published versions. Submit and approve before publication; stale or noninteger revisions rejected on edit, transition and delete. Deletion requires an exact current revision in the DELETE JSON body and prior unpublishing. Failed publication (including slug collision) is transactional. Unpublishing/deleting removes the project from featured selections. One admin can still submit and approve; history tracks actions only. Homepage/profile changes apply immediately.
When the backend is unreachable, client API calls enter exponential backoff and the UI shows a lightweight “Backend offline” banner with retry timing and manual retry.

PNG, JPEG, WebP only: canonical base64, maximum 10 MiB input AND output, 16 million pixels, maximum dimension 8192, animation rejected when decoder reports multiple pages, maximum two concurrent decodes per API process, and 100 MiB total stored quota. Sharp decodes and re-encodes, auto-orients and strips metadata by default. IDs hash normalized bytes. Admin previews are allowed; anonymous media requests are permitted only when a URL is referenced by published item image/body or public profile data. Reference matching is conservative substring matching; this is not a document classification or secret-storage system. Published content can be copied and previously downloaded images cannot be recalled. Never upload confidential material. Legacy M2 BLOBs keep their IDs and original data; legacy images are sanitized on delivery or return 404 if invalid. Replace invalid legacy files manually via the media library. No malware scanning, distributed resource limits, exhaustive decoder attack testing, or independent review roles are provided. Native dependency audit remains mandatory.

## Backup, migration and recovery

Stop frontend and API services before operator backup or restore. Use the actual DATABASE_PATH from the old API configuration, resolving relative paths from apps/api. The helper creates a consistent SQLite backup (including committed WAL content) and refuses any existing destination or sidecar. It does not overwrite your data. Back up `.env` files separately to a protected location; backups contain credential hashes, sessions and contact data, so restrict access and store encrypted where appropriate.

```powershell
# Run from the new portfolio-app root; replace example paths with your actual paths.
node scripts/backup-db.mjs "C:/Projects/old/apps/api/data/portfolio.sqlite" "C:/Backups/portfolio-before-m21.sqlite"
node scripts/backup-db.mjs "C:/Backups/portfolio-before-m21.sqlite" "C:/Projects/new/apps/api/data/portfolio.sqlite"
```

Copy configuration securely, point DATABASE_PATH to the new copy, then start the new API. M2.1 adds `cms_media.normalized` with default 0; old rows and URLs remain intact. Migration is idempotent under single-instance startup. Verify all existing accounts, published and pending entries, media, homepage, bookmarks, messages and sessions. Do not downgrade edited M2.1 data to older code. To roll back, stop services and restore the pre-upgrade backup to a NEW file; configure the old application to use that file. Changes after the snapshot will not be included. Rotate/revoke sessions as appropriate before resuming a recovered production database. The backup script verifies integrity and foreign-key checks, but cannot prove business completeness; inspect restored records before sign-off.

See VALIDATION.md and evidence/m21-* for current executed checks, limitations, and mandatory acceptance gates. No external repository or deployment has been modified.
