import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export type OAuthProvider = 'google' | 'github';
export type OAuthIdentity = {
  providerUserId: string;
  email: string;
  emailVerified: boolean;
  name: string;
};
export type AuthEmail = { to: string; subject: string; text: string; html: string };

export const createOpaqueToken = () => randomBytes(32).toString('hex');
export const hashOpaqueToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const createPkceVerifier = () => randomBytes(32).toString('base64url');
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

export function migrateAuth(db: DatabaseSync) {
  const hasColumn = (table: string, column: string) =>
    (db.prepare('PRAGMA table_info(' + table + ')').all() as Array<{ name: string }>).some(c => c.name === column);
  const addColumn = (table: string, column: string, definition: string) => {
    if (!hasColumn(table, column)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + definition);
  };

  addColumn('users', 'account_status', "TEXT NOT NULL DEFAULT 'active' CHECK(account_status IN ('pending_verification','active','suspended','disabled'))");
  addColumn('users', 'email_verified_at', 'TEXT');
  addColumn('users', 'last_login_at', 'TEXT');
  addColumn('users', 'password_changed_at', 'TEXT');
  addColumn('users', 'failed_login_count', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('users', 'locked_until', 'INTEGER');

  addColumn('sessions', 'public_id', "TEXT NOT NULL DEFAULT ''");
  addColumn('sessions', 'created_at', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('sessions', 'last_seen_at', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('sessions', 'user_agent', "TEXT NOT NULL DEFAULT ''");
  addColumn('sessions', 'ip_hash', 'TEXT');
  addColumn('sessions', 'revoked_at', 'INTEGER');

  const now = Date.now();
  db.prepare("UPDATE sessions SET public_id=lower(hex(randomblob(16))) WHERE public_id=''").run();
  db.prepare('UPDATE sessions SET created_at=?,last_seen_at=? WHERE created_at=0 OR last_seen_at=0').run(now, now);

  db.exec([
    'CREATE UNIQUE INDEX IF NOT EXISTS sessions_public_id_idx ON sessions(public_id);',
    'CREATE INDEX IF NOT EXISTS sessions_user_active_idx ON sessions(user_id,revoked_at,expires);',
    "CREATE TABLE IF NOT EXISTS auth_tokens(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,purpose TEXT NOT NULL CHECK(purpose IN ('verify_email','password_reset')),token_hash TEXT NOT NULL UNIQUE,expires INTEGER NOT NULL,created_at INTEGER NOT NULL,used_at INTEGER);",
    'CREATE INDEX IF NOT EXISTS auth_tokens_user_purpose_idx ON auth_tokens(user_id,purpose,expires);',
    "CREATE TABLE IF NOT EXISTS oauth_accounts(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,provider TEXT NOT NULL CHECK(provider IN ('google','github')),provider_user_id TEXT NOT NULL,email TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(provider,provider_user_id),UNIQUE(provider,user_id));",
    'CREATE INDEX IF NOT EXISTS oauth_accounts_user_idx ON oauth_accounts(user_id);',
    "CREATE TABLE IF NOT EXISTS oauth_states(state_hash TEXT PRIMARY KEY,provider TEXT NOT NULL CHECK(provider IN ('google','github')),intent TEXT NOT NULL CHECK(intent IN ('login','link')),code_verifier TEXT NOT NULL,user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,session_token_hash TEXT,expires INTEGER NOT NULL,created_at INTEGER NOT NULL);",
    'CREATE INDEX IF NOT EXISTS oauth_states_expiry_idx ON oauth_states(expires);',
    "CREATE TABLE IF NOT EXISTS auth_events(id INTEGER PRIMARY KEY,actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,subject_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,event TEXT NOT NULL,ip_hash TEXT,user_agent TEXT NOT NULL DEFAULT '',metadata TEXT NOT NULL DEFAULT '{}',created_at INTEGER NOT NULL);",
    'CREATE INDEX IF NOT EXISTS auth_events_created_idx ON auth_events(created_at DESC);',
    'CREATE INDEX IF NOT EXISTS auth_events_subject_idx ON auth_events(subject_user_id,created_at DESC);'
  ].join('\n'));
}

function providerCredentials(provider: OAuthProvider, env: NodeJS.ProcessEnv) {
  const clientId = provider === 'google' ? env.GOOGLE_CLIENT_ID : env.GITHUB_CLIENT_ID;
  const clientSecret = provider === 'google' ? env.GOOGLE_CLIENT_SECRET : env.GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('OAuth provider is not configured.');
  return { clientId, clientSecret };
}

export function oauthRedirectUri(provider: OAuthProvider, appOrigin: string) {
  return appOrigin + '/api/auth/oauth/' + provider + '/callback';
}

export function buildOAuthAuthorizationUrl(
  provider: OAuthProvider,
  state: string,
  challenge: string,
  redirectUri: string,
  env: NodeJS.ProcessEnv = process.env
) {
  const credentials = providerCredentials(provider, env);
  const url = new URL(provider === 'google'
    ? 'https://accounts.google.com/o/oauth2/v2/auth'
    : 'https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', credentials.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (provider === 'google') {
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('prompt', 'select_account');
  } else {
    url.searchParams.set('scope', 'read:user user:email');
  }
  return url.toString();
}

async function providerJson(url: string, init: RequestInit, fetcher: typeof fetch) {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('OAuth provider request failed.');
  return await response.json() as Record<string, unknown>;
}

export async function exchangeOAuthCode(
  provider: OAuthProvider,
  code: string,
  verifier: string,
  redirectUri: string,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch
) {
  const credentials = providerCredentials(provider, env);
  if (provider === 'google') {
    const body = new URLSearchParams({
      grant_type: 'authorization_code', code, client_id: credentials.clientId,
      client_secret: credentials.clientSecret, redirect_uri: redirectUri, code_verifier: verifier
    });
    const data = await providerJson('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body
    }, fetcher);
    if (typeof data.access_token !== 'string') throw new Error('OAuth provider did not return an access token.');
    return data.access_token;
  }
  const data = await providerJson('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: credentials.clientId, client_secret: credentials.clientSecret,
      code, redirect_uri: redirectUri, code_verifier: verifier
    })
  }, fetcher);
  if (typeof data.access_token !== 'string') throw new Error('OAuth provider did not return an access token.');
  return data.access_token;
}

export async function fetchOAuthIdentity(provider: OAuthProvider, accessToken: string, fetcher: typeof fetch = fetch): Promise<OAuthIdentity> {
  const headers = { Authorization: 'Bearer ' + accessToken, Accept: 'application/json', 'User-Agent': 'portfolio-app-auth' };
  if (provider === 'google') {
    const data = await providerJson('https://openidconnect.googleapis.com/v1/userinfo', { headers }, fetcher);
    if (typeof data.sub !== 'string' || typeof data.email !== 'string' || data.email_verified !== true) {
      throw new Error('Google did not provide a verified email address.');
    }
    return {
      providerUserId: data.sub, email: data.email.toLowerCase(), emailVerified: true,
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 120) : data.email.split('@')[0]
    };
  }
  const user = await providerJson('https://api.github.com/user', { headers }, fetcher);
  if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id)) throw new Error('GitHub identity is invalid.');
  const emails = await providerJson('https://api.github.com/user/emails', { headers }, fetcher);
  const list = Array.isArray(emails) ? emails as Array<Record<string, unknown>> : [];
  const primary = list.find(e => e.primary === true && e.verified === true && typeof e.email === 'string');
  if (!primary || typeof primary.email !== 'string') throw new Error('GitHub did not provide a verified primary email address.');
  const fallbackName = typeof user.login === 'string' ? user.login : primary.email.split('@')[0];
  return {
    providerUserId: String(user.id), email: primary.email.toLowerCase(), emailVerified: true,
    name: typeof user.name === 'string' && user.name.trim() ? user.name.trim().slice(0, 120) : fallbackName.slice(0, 120)
  };
}

export async function sendAuthEmail(message: AuthEmail, env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return false;
  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Transactional email delivery failed.');
  return true;
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
