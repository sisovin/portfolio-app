# M2.1 v0.2.1 — validation and acceptance

**Verdict: HARDENED DEVELOPMENT CANDIDATE; OPERATIONAL ACCEPTANCE NOT GRANTED.** No documented local M1.2 or M2 sign-off supplied. No external hosting or GitHub changes. Source extracted from Personal_Portfolio_M2_v0.2.0.zip; changes isolated from prior package. All fixtures disposable.

| Check | Result | Actual scope |
|---|---|---|
| Node / npm | PASS | Node 22.16.0 / npm 10.9.2 |
| Source syntax and DB bootstrap | PASS | 35 TS/TSX files; simulated M1 schema migration, FK cascade |
| Partial backend type diagnostic | PASS | Real Node and sharp types, substituted Nest/Express declarations; not full typecheck |
| Security unit tests | 6/6 PASS | Actual crypto and cookie policy |
| Direct controller checks | 17/17 PASS | Actual controller, SQLite and native sharp, substitute decorators/response |
| Native image security checks | 7/7 PASS | sharp 0.34.1 / libvips 8.16.1 installed globally; valid formats, size/pixels, orientation, metadata, corrupt input, concurrency |
| SQLite recovery | 5/5 PASS | M2-shaped legacy media schema, 10 tables, WAL snapshot, injected rollback, new-file restore, corrupt/overwrite rejection |
| Rich-text | PASS | JSX renderer substitute; no raw HTML execution, unsafe schemes rejected; not live React/XSS penetration test |
| Responsive diagnostics | 95/95 PASS | 19 source-derived layouts at 320, 390, 768, 1024, 1440; fallback fonts/icons and test data; no hydration |
| npm registry | BLOCKED | EAI_AGAIN DNS; offline ENOTCACHED |
| Full dependencies / lockfile / framework typecheck / build | NOT VERIFIED | Registry unavailable; global sharp test does not establish project installation |
| Live HTTP / interactive browser / npm audit | NOT RUN | Framework dependencies missing |
| Human visual and production approval | PENDING | No sign-off |

## Remediation implemented

- Full bounded image decode/re-encode replaces signature-only upload; validates allowed format and pixel/dimension bounds, strips metadata and normalizes orientation. The original M2 schema's legacy images are sanitized on delivery without changing IDs. Native image library is a new dependency; tested global version 0.34.1, project range ^0.34.1 requires lockfile and audit before approval.
- Draft-only and unreferenced media requires admin session; anonymous access checked against published content/public profile. No-store media response. Legacy invalid assets fail closed. Substring reference detection is conservative; previously public files cannot be recalled. No malware scanner, exhaustive native library hardening or distributed decode limits.
- Revision checks require actual safe integers; deletion now needs revision. Featured selection cleanup occurs in unpublish/delete transaction. Slug-conflict publish and injected DB transaction failure leave previous state intact. Existing one-admin review policy retained.
- SQLite backup/restore script refuses overwrite and sidecars; checks consistency and integrity. Recovery test restores all ten tables including binary media, sessions and drafts. Tests use simulated M2-shaped schema, not user's production database.
- Layout checker now rejects missing CSS and zero/incorrect page count. New live browser assertions exercise Bold toolbar and draft media privacy, but have not run. New local runner invokes image and recovery tests. No claimed pixel-perfect visual parity.

## Mandatory release gate (owner sign-off)

1. Run and document M1.2 and M2 acceptance in isolated environments; record package/lockfile hashes and approval. Preserve source archives.
2. Resolve registry access, install project dependencies normally, retain lockfile; run typecheck, production build, actual Next/Nest HTTP integration and dependency audit. Review sharp/native platform installation and audit findings.
3. Run `scripts/accept-local.ps1` with disposable DB; inspect real browser results including auth roles, editor formatting/preview, publish and unpublish, media visibility, layout and keyboard navigation. Review real screenshots against supplied reference.
4. Verify migration and restoration on a **copy** of existing database using README procedures. Confirm actual accounts, media, drafts and messages; rehearse rollback and protect backup files.
5. Record version, date, operator, lockfile hash, evidence location, outstanding risks and explicit human approval. Do not promote to production or advance to M3 until all gates pass.

## M3.5 v0.3.5 — Advanced CMS functional acceptance checklist (mapped 1:1)

| # | Scope point | Acceptance check | Evidence reference |
|---|---|---|---|
| 1 | Rich-text editor create, edit and save | Admin can create/edit draft content in Markdown editor, use toolbar helpers, preview rendered output, and persist draft updates. | `apps/web/components/cms-tools.tsx` (`Editor`), `scripts/check-rich-text.cjs` |
| 2 | Image upload, preview and retrieval | Admin can upload PNG/JPEG/WebP, preview selected/uploaded images in CMS, and retrieve stored media via `/api/public/media/:id` with access rules enforced. | `apps/web/components/cms-tools.tsx` (`MediaLibrary`), `apps/api/src/main.ts` (`POST /admin/media`, `GET /public/media/:id`), `scripts/smoke.mjs` |
| 3 | Media library management | Admin can list media, update alt text, open image URL, and delete only when not referenced by published content, profile, or pending draft. | `apps/api/src/main.ts` (`GET/PUT/DELETE /admin/media`), `apps/api/src/cms.ts` (`mediaInUse`), `apps/web/components/cms-tools.tsx` (`MediaLibrary`) |
| 4 | Project CRUD operations | Admin can create, edit, list, and delete project entries with revision protection and publish-state constraints. | `apps/api/src/main.ts` (`/admin/items` CRUD), `scripts/smoke.mjs` |
| 5 | Custom project category management | Admin can set/update project category via `label`; public project filter dynamically reflects category values. | `apps/api/src/main.ts` (`saveItem` label), `apps/web/components/project-filter.tsx` |
| 6 | Blog post management | Admin can create/edit/list/delete blog entries with the same validation, revision, and workflow protections as projects. | `apps/api/src/main.ts` (`isType`, `/admin/items`), `apps/web/components/dashboard.tsx` (`blog` tab) |
| 7 | Draft, review, publish and unpublish workflows | Content transition path is enforced (`draft -> review -> publish`), return-to-draft is supported, unpublish is explicit, and invalid transitions are rejected. | `apps/api/src/main.ts` (`stage`, `transition`), `apps/web/components/dashboard.tsx`, `scripts/smoke.mjs` |
| 8 | Dynamic homepage configuration | Admin can reorder/toggle homepage sections (hero always enabled), set project/blog limits, manage featured projects, and update CTA copy. | `apps/api/src/cms.ts` (`validateHome`), `apps/api/src/main.ts` (`/admin/home`), `apps/web/components/cms-tools.tsx` (`HomeEditor`) |
| 9 | Image validation and upload security | Upload pipeline enforces type/size/pixel/dimension limits, rejects malformed/animated payloads, strips metadata, bounds decode concurrency, and enforces storage quota. | `apps/api/src/image-security.ts`, `apps/api/src/cms.ts` (`parseImage`), `scripts/check-image-security.cjs` |
| 10 | Database persistence after application restart | Disposable acceptance run validates that CMS fixtures (published item, referenced media, homepage CTA/featured config) persist after API restart. | `scripts/accept-local.ps1`, `scripts/smoke.mjs`, `scripts/verify-restart.mjs` |

## M3.6 v0.3.6 — Dashboard/RBAC/responsive acceptance checklist (mapped 1:1)

| # | Scope point | Acceptance check | Evidence reference |
|---|---|---|---|
| 1 | Administrator dashboard and management navigation | Admin login lands on admin dashboard and can navigate management tabs (content, homepage, media, users, messages, profile) from one consolidated dashboard. | `apps/web/components/dashboard.tsx`, `apps/web/components/nav.tsx` |
| 2 | User dashboard and personal profile | User login lands on user dashboard with profile section and personal saved/bookmark content views. | `apps/web/app/user/dashboard/page.tsx`, `apps/api/src/main.ts` (`GET /me/bookmarks`, `PUT /me/profile`) |
| 3 | Role-based permissions | API enforces role checks on admin and user routes; wrong-role or unauthenticated access is denied by server-side session+role guards. | `apps/api/src/main.ts` (`require(req,'admin')`, `require(req,'user')`, `POST /auth/login/:role`) |
| 4 | User account management | Registration, email verification, login, password reset/change, account status handling, and admin user-status actions are covered by auth endpoints/workflow. | `apps/api/src/auth-controller.ts`, `apps/web/components/auth.tsx`, `apps/api/src/main.ts` (`GET /admin/users`) |
| 5 | Navigation consistency | Public/admin/user navigation surfaces remain role-aware and route-consistent across desktop and mobile menu states. | `apps/web/components/nav.tsx`, `apps/web/components/auth.tsx` |
| 6 | Responsive desktop, tablet and mobile layouts | Source snapshot/layout checks and live-browser acceptance include responsive viewport coverage for key breakpoints. | `scripts/render-source-snapshots.cjs`, `scripts/check-snapshot-layout.py`, `scripts/live-browser.py` |
| 7 | Authentication and authorization regression testing | Local acceptance flow re-runs auth/session-protected smoke checks and restart integrity checks before sign-off. | `scripts/accept-local.ps1`, `scripts/smoke.mjs`, `scripts/verify-restart.mjs` |
