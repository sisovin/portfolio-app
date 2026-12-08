# M2 v0.2.0 — acceptance report

**Development candidate only. Operational acceptance NOT GRANTED.** The prior M1.2 report records conditional source acceptance and no documented local human approval. This isolated candidate must not replace the accepted installation until M1.2 is locally signed off, then M2 independently accepted. No external deployment or repository change was made.

| Check | Result | Scope |
|---|---|---|
| TypeScript/TSX syntax | 34 files PASS | Transpilation only |
| Backend strict type diagnostic | PASS | Local Node typings and framework substitute declarations |
| Security tests | 6/6 PASS | Actual Node crypto and validation |
| Controller checks | 15/15 PASS | Actual controller and SQLite, simulated Nest decorators and HTTP response |
| Legacy schema migration | PASS | Simulated legacy DB; existing profile, users and content preserved |
| Rich-text renderer | PASS | JSX diagnostic; not penetration testing |
| Responsive layouts | 95/95 PASS | 19 static source-derived layouts at 320, 390, 768, 1024, 1440 px |
| npm registry | BLOCKED | EAI_AGAIN DNS failure |
| Framework dependency lockfile, full typecheck/build | NOT VERIFIED | Missing dependencies |
| Live HTTP, React hydration, browser interactions and audit | NOT RUN | Missing dependencies |
| Human visual acceptance | PENDING | No sign-off supplied |

See evidence/ for logs and diagnostic screenshots. Static layouts use fallback fonts/icons, test states and a substitute JSX renderer; they do not prove real browser interaction or exact reference parity. Media signatures are checked but full image decoding, malware scanning and metadata stripping are not implemented. Media is public by URL even when only referenced in a draft. Upload public-safe assets only. The Markdown editor supports a bounded formatting subset with preview rather than a WYSIWYG editor. One administrator may both submit and approve; no independent reviewer role. Publishing history records actions, not recoverable full historical revisions. Homepage/profile edits take effect immediately and do not use the item review workflow.

## Mandatory acceptance

1. Retain the original M1.2 package and run its acceptance script; record date, owner approval, lockfile and evidence. See M1.2-BASELINE.md.
2. Back up the stopped database (including any WAL state; use a consistent SQLite backup) and environment configuration. Run M2 on a separate copy. Never downgrade a database with M2 edits into M1.2; restore the pre-upgrade backup instead.
3. Install dependencies on a network with registry access, retain package-lock.json, install Python Playwright and Chromium, then run `powershell -ExecutionPolicy Bypass -File scripts/accept-local.ps1`. Inspect all logs, fix failures and review npm audit. The supplied live tests are unexecuted here.
4. Verify existing accounts, content, bookmarks, messages and profile survive migration. Confirm unauthorized CMS access is denied, draft changes do not alter public content until approval, stale revisions are rejected, media limits and reference checks work, and homepage controls persist after restart. Check actual desktop/mobile UI, keyboard usability, editor preview and image display. Confirm approval explicitly before deployment.
