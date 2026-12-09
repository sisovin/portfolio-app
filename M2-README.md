# Personal Portfolio Platform · v0.2.0 (M2 development candidate)

## M2 advanced CMS

Preserves the stone/orange reference UI, Next.js/TypeScript/Tailwind, NestJS and SQLite. M1.2 operational acceptance has not been evidenced; use this candidate in a separate development folder only until the prerequisite and M2 acceptance gates pass.

- Admin content editor: formatted Markdown toolbar, preview, links, lists, headings, code, quotations and library images; no raw HTML rendering.
- Media library: PNG/JPEG/WebP, 10 MiB per file, 100 MiB total, SHA-256 deduplication, editable alt text, image selection for profile and entries, referenced-image deletion protection. All uploaded images are public by URL, including draft assets. Do not upload confidential files. Signature checks are not full decoding or malware scans.
- Homepage: toggle/reorder sections (hero required), featured published project selection, project/article limits and CTA copy. Home/profile settings save directly.
- Item publishing: save draft → submit for review → approve/publish, or return to draft; unpublish before deleting. Existing published content stays visible until a revision is approved. Optimistic revision check rejects stale changes. History records actions; not version rollback or separation of reviewer roles.
- Database upgrade: additive cms_drafts, cms_events, cms_home, cms_media tables. Existing rows are preserved. Back up stopped DB and environment; use a separate copy; rollback by restoring backup, not by running old code on edited M2 data.

## Local acceptance

Node 22.16+, npm registry access, Python Playwright and Chromium. From the extracted portfolio-app folder:

```powershell
python -m pip install playwright
python -m playwright install chromium
powershell -ExecutionPolicy Bypass -File scripts/accept-local.ps1
```

See VALIDATION.md for actual evidence and blockers. The retained M1.2 guide below describes original routes and setup; its earlier version-specific scope and claims about absent CMS features/no schema changes are superseded by this M2 section.

---

# Retained M1.2 setup reference

A full-stack personal portfolio starter with a Next.js visitor experience, NestJS content API, Tailwind CSS 4, TypeScript and a persistent SQLite database. The initial personal branding uses Chieng Sisovin. Seeded projects, article text and professional entries are illustrative and should be reviewed or replaced before publication.

## UI reference integration (M1.1 / M1.2)

The supplied Alex Morgan HTML prototype is the visual reference, not the runtime or a source of personal facts. This version uses its stone background, orange brand palette, serif headings, gradient portrait/letter artwork, floating counters, project filters, editorial article lists, career timeline, rounded buttons, login cards, footer and dashboard styling. Inter and Instrument Serif are installed through Fontsource and served by Next.js; the Tailwind CDN is not used.

The original Next.js routes and NestJS/SQLite data contracts remain intact. No localStorage database, demo credentials, invented awards, skill percentages or sample activity history from the reference were imported. The first three published projects by display order appear in the featured section; categories use the existing Label field. Skills use actual configured tags rather than unsupported percentage scores. The CMS keeps its original inline editing and read-only account directory; it does not adopt the prototype's user deletion, reset-all, or modal forms. A contact project-type field, second project URL and résumé link are not implemented in this visual-only revision.

### Upgrading from v0.1.0 or v0.1.1

Stop both applications and back up your existing database and `.env` files. Extract the new archive to a separate folder. If migrating existing data, copy your backed-up database and environment configuration into the corresponding new paths while the API is stopped; preserve the configured DATABASE_PATH. No schema migration or reseeding is required. Run `npm install` to resolve the framework and Fontsource packages, then follow the validation guide. Do not overwrite a working installation without a backup.

## Features

- Responsive light interface, stone/orange color palette, Inter and Instrument Serif typography, branded navigation and mobile menu.
- Home, About, Projects, Blog posts, Skills, Experiences, Contact; project and article detail routes.
- Server-rendered public content; a service-unavailable state rather than silently displaying stale data.
- Admin-only dashboard, metrics, editable brand/biography, profile and content images via URLs, CRUD, draft/published state, sorting, contact inbox, read-only account directory, password change.
- User registration and login, separate dashboard, saved articles/projects, editable display name, password change, sign-out.
- Database-persisted accounts, sessions, content, bookmarks and messages. No third-party authentication or remote database required.

## Quick start (Windows 11 / PowerShell)

Requirements: Node.js 22.16+ (Node 22 LTS recommended), npm, internet access to the npm registry for the initial install. Node's built-in `node:sqlite` is experimental in Node 22; no native npm SQLite extension is required.

Extract the ZIP. Open a terminal in `portfolio-app`, where the root `package.json` is located.

```powershell
node -v
npm -v
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
notepad apps/api/.env
```

Set your own admin email and a unique password of at least 12 characters. Do not use the example password; the API deliberately refuses to initialize an administrator with that placeholder. The local `APP_ORIGIN` must match the address used in the browser exactly (`http://localhost:3000` by default).

```powershell
npm install
npm run dev
```

Open these URLs in your browser:

| Portal | URL |
|---|---|
| Public portfolio | http://localhost:3000 |
| Admin login | http://localhost:3000/admin/login |
| Admin dashboard | http://localhost:3000/admin/dashboard |
| User login | http://localhost:3000/user/login |
| User registration | http://localhost:3000/user/register |
| User dashboard | http://localhost:3000/user/dashboard |
| Health endpoint | http://localhost:3000/api/health |

The first successful API startup creates the database and admin account. Changing `ADMIN_EMAIL` or `ADMIN_PASSWORD` after bootstrap does not overwrite an existing account. Use the dashboard password change feature. No credentials are embedded in the web application. For local-only recovery with a disposable database, stop the application and remove the SQLite database files (this erases all records).

macOS/Linux: replace the two `Copy-Item` commands with `cp` and edit the API env file in your editor.

## Architecture

```text
Browser (same-origin requests)
  |  localhost:3000
  v
Next.js App Router / React / Tailwind CSS
  |  /api/* rewrite + server-side fetches
  v
NestJS REST API (127.0.0.1:4000)
  |  input validation, role checks, parameterized SQL
  v
SQLite (persistent file, WAL, foreign keys)
```

```
portfolio-app/
  apps/
    web/                   Next.js frontend
      app/                 public routes, login, dashboards
      components/          reusable page and dashboard components
      lib/api.ts            typed API client and SSR fetch helpers
      next.config.ts        same-origin proxy and response headers
    api/                   NestJS backend
      src/main.ts           API controller, auth, validation, services
      src/security.ts       password hashing, tokens, validation
      src/store.ts          database initialization and schema
      src/seed.ts           editable starter content
      test/                dependency-free unit tests
  scripts/                 source checks and local API smoke test
  README.md
  VALIDATION.md
```

## Data model

| Table | Purpose |
|---|---|
| `users` | Unique email, name, password hash, admin/user role |
| `sessions` | SHA-256 hash of an opaque random token, owner, expiry |
| `profile` | Single JSON profile and brand configuration |
| `items` | Project/blog/skill/experience entries, unique type+slug, draft/public status |
| `messages` | Contact messages and review status |
| `bookmarks` | Unique user-to-item association, foreign-key cascades |

SQLite stores the database at `apps/api/data/portfolio.sqlite` by default. The API process runs in its workspace, so relative paths resolve there. Back up the database using SQLite's backup facilities, or stop the API before copying the database files. Keep database files and `.env` out of source control.

## REST API

All endpoints have the `/api` prefix.

| Access | Method and path |
|---|---|
| Public | GET `/health`, `/public/portfolio`, `/public/items/:type/:slug` |
| Public | POST `/public/contact`, `/auth/register`, `/auth/login/:role`, `/auth/logout` |
| Any session | GET `/auth/me`; PUT `/me/password` |
| Admin | GET `/admin/dashboard`, `/admin/items`, `/admin/profile`, `/admin/messages`, `/admin/users` |
| Admin | POST `/admin/items`; PUT `/admin/items/:id`, `/admin/profile`, `/admin/messages/:id`; DELETE `/admin/items/:id` |
| User | GET `/me/bookmarks`; POST/DELETE `/me/bookmarks/:id`; PUT `/me/profile` |

The browser uses an HTTP-only cookie with a seven-day expiration. Non-read requests require the configured Origin header. Login/contact/password routes have a basic in-memory rate limiter; all public registrations receive the `user` role, regardless of submitted fields. Admin mutations require a valid admin session. Plain-text content is rendered as React text, not arbitrary HTML. The frontend never receives stored password hashes or raw database sessions.

## Development and acceptance

```powershell
npm test
npm run typecheck
node scripts/check-source.cjs
npm run build
npm start
```

`npm run dev` runs both services with watch mode. `npm start` requires a successful build. Keep `API_ORIGIN` set before building Next.js. See `VALIDATION.md` for the acceptance gate and the optional local smoke test.

## Before publishing

This is a local-development release, not a certified production deployment. First review all starter text, replace demonstration entries with approved content, set your contact information and image URLs, and complete browser and API acceptance testing. For public hosting, configure HTTPS and secure cookies, use a reverse proxy, keep the API private, set the exact HTTPS `APP_ORIGIN`, add deployment-specific CSP, rate limits and monitoring, implement email verification and password recovery, add a privacy notice and data retention/deletion workflow, and establish tested backups. External image URLs can expose visitor requests to image hosts; use trusted self-hosted images. The contact inbox stores messages; it does not send email automatically. The baseline does not implement file uploads, rich-text editing, OAuth, analytics tracking, multi-admin provisioning, or drag-and-drop navigation editing.

The dependencies use compatible major-version ranges. No lockfile is included because npm registry access was unavailable at generation time; generate and commit `package-lock.json` on the first successful install, then use `npm ci` for reproducibility. Review dependency security advisories before deployment.

## M1.2 operational-baseline procedure

See `VALIDATION.md` for the executed checks and unresolved blockers. Run `python -m pip install playwright`, then `python -m playwright install chromium`, then `powershell -ExecutionPolicy Bypass -File scripts/accept-local.ps1` from the repository root. It creates a disposable database, builds and starts the production-mode app on ports 3100/4100, tests HTTP and browser flows, restarts the API, checks audit results, and cleans up. It is not a substitute for reviewing the real UI and signing the gate. No real portfolio data should be used for destructive acceptance tests.

`APP_ORIGIN` must be the exact browser origin, without a trailing slash. HTTP is permitted for localhost/127.0.0.1/[::1] only; HTTPS always requires a Secure cookie. For normal local development continue using port 3000 and the separate personal DB configured in `.env`.

Diagnostic screenshots under `evidence/` render source TSX with a minimal JSX renderer, local Tailwind compiler and placeholder icons/fallback fonts. They are not a running Next.js preview or proof of live browser interactions. `scripts/check-controller.cjs` uses real SQLite and controller methods but replaces Nest decorators/HTTP responses; it does not test framework transport. See validation for the precise acceptance boundary.
