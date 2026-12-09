# M3 v0.3.0 — Advanced authentication and account lifecycle

## Scope
M3 adds password registration with email verification, secure password recovery, Google and GitHub OAuth with PKCE, account suspension/disablement, session inventory/revocation and authentication audit events. The existing Next.js + NestJS + SQLite architecture and visual system are preserved. No OAuth secrets or email credentials are committed.

## Configuration
Set these only in apps/api/.env or deployment secret storage:
- APP_ORIGIN: exact public origin, no trailing slash.
- COOKIE_SECURE=true in production HTTPS. Non-loopback HTTP is rejected.
- AUTH_AUDIT_SALT: stable random secret for IP pseudonymization.
- RESEND_API_KEY and EMAIL_FROM: Resend transactional email credentials and verified sender.
- GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET: optional Google OAuth.
- GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET: optional GitHub OAuth.
- ADMIN_EMAIL and ADMIN_PASSWORD: administrator bootstrap.

OAuth callback URLs:
- https://YOUR_DOMAIN/api/auth/oauth/google/callback
- https://YOUR_DOMAIN/api/auth/oauth/github/callback

## Behavior
- New password accounts start pending_verification and receive a single-use, hashed 30-minute email verification link. Pending accounts cannot sign in.
- Existing M2.1 accounts are migrated as active to preserve compatibility.
- Password reset tokens are hashed, single-use and expire after 30 minutes. Reset revokes all sessions and outstanding auth tokens.
- Google requires email_verified=true. GitHub requires a verified primary email from /user/emails.
- OAuth uses state, PKCE S256, server-side token exchange and explicit account linking. Existing password accounts are never silently merged by matching email.
- Sessions use random opaque HttpOnly cookies, SameSite=Lax, Secure on HTTPS, seven-day lifetime and server-side SHA-256 token hashes.
- Users can list active sessions, revoke one session or revoke all other sessions. Password change/reset revokes all sessions.
- Eight failed password attempts trigger a 15-minute account lock.
- Administrators can set user accounts active, suspended or disabled. Suspension/disablement revokes sessions.
- Authentication events include login, registration, verification, recovery, OAuth, session and account status changes. IP addresses are hashed with a server-side salt.

## API
- POST /api/auth/register
- POST /api/auth/login/:role
- GET /api/auth/me
- POST /api/auth/logout
- POST /api/auth/verify-email/confirm
- POST /api/auth/verify-email/resend
- POST /api/auth/password/forgot
- POST /api/auth/password/reset
- GET /api/auth/oauth/:provider/start
- GET /api/auth/oauth/:provider/callback
- GET /api/auth/sessions
- POST /api/auth/sessions/revoke-others
- POST /api/auth/sessions/revoke/:id
- GET /api/auth/providers
- GET /api/auth/events
- POST /api/auth/admin/users/:id/status

## Validation and release
Run npm ci, npm run typecheck, npm test, npm run build, then scripts/accept-local.ps1 on Windows. Test migration and recovery on a copy of the database. Configure real OAuth apps, Resend sender and HTTPS before live testing. Review npm audit and browser evidence.

## Limitations
No MFA, passkeys, enterprise SSO, administrator delegation, account deletion/export or shared distributed rate limiter. Rate limiting is process-local and resets on restart; production horizontal scaling requires shared throttling. Email and OAuth remain unavailable until credentials are configured. Do not promote or merge until local tests, provider integration, database recovery and explicit human acceptance are complete.