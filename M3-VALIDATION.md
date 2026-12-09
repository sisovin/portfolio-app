# M3 v0.3.0 — Implementation and validation record

Status: feature implementation committed; local runtime and provider acceptance pending. No merge to main and no production deployment.

- Repository: sisovin/portfolio-app
- Base branch: main
- Feature branch: feature/m3-advanced-auth-v0.3.0
- Baseline commit: 54ca8209399123a70741b87506724381e4fb22a5
- M2.1 acceptance signoff on main remains blank and PENDING.

## Implemented
- Additive SQLite migration for account status, verification, lockout and session metadata.
- Hashed single-use verification and password-reset tokens.
- Google/GitHub OAuth with state, PKCE S256 and verified-email checks.
- Explicit provider account linking, no automatic email-based merge.
- Session listing and revocation, password-reset session invalidation.
- Account suspension/disablement and login lockout.
- Authentication event audit table and security center UI.
- Registration, email verification, forgot-password and reset-password screens.
- Version metadata updated to 0.3.0; no new runtime dependency.

## Validation status
| Gate | Result |
|---|---|
| GitHub feature branch | PASS |
| Feature source commits | PASS |
| Main branch unchanged | PASS |
| npm ci | NOT RUN |
| Full typecheck/build | NOT RUN |
| Automated and live API tests | NOT RUN |
| Google/GitHub live OAuth | NOT CONFIGURED |
| Resend email verification/recovery | NOT CONFIGURED |
| Browser/mobile acceptance | NOT RUN |
| Dependency audit | NOT RUN |
| M2.1 human acceptance evidence | PENDING |

## Mandatory acceptance
1. Migrate and restore a copy of the M2.1 database; verify accounts, sessions, CMS content, bookmarks, messages and media.
2. Test registration, duplicate email, verification expiry/replay/resend and verified login.
3. Test password reset expiry/replay, session revocation and generic responses.
4. Test OAuth state mismatch, expired state, PKCE, unverified email, linked provider conflicts and callback failures.
5. Test role isolation, account suspension, lockout, logout and session revocation.
6. Verify audit records never contain passwords, raw tokens, OAuth codes, access tokens or raw IP addresses.
7. Run npm ci, typecheck, tests, production build, npm audit and live browser/API tests.
8. Configure OAuth apps, verified Resend sender and HTTPS in private environment settings.
9. Record evidence and explicit human signoff before merging or deploying.

Known limitations: no MFA/passkeys/SSO, no admin delegation, no account deletion/export, no shared distributed rate limiter. Existing M2.1 accounts are grandfathered active. Email and OAuth require private credentials. This branch is not production approved.