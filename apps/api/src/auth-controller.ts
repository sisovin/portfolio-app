import { Controller, Get, Post, Req, Res, Body, Param, HttpException, Inject } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { Service } from './main';
import {
  buildOAuthAuthorizationUrl, createOpaqueToken, createPkceVerifier, escapeHtml,
  exchangeOAuthCode, fetchOAuthIdentity, hashOpaqueToken, migrateAuth,
  oauthRedirectUri, pkceChallenge, sendAuthEmail, type OAuthProvider
} from './auth';
import { hashPasswordAsync, newToken, tokenHash, validEmail, validPassword, secureCookieFor } from './security';

const COOKIE = 'portfolio_session';
const TTL = 7 * 24 * 60 * 60 * 1000;
const cookieValue = (req: Request) => req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) || '';
const fail = (status: number, message: string): never => { throw new HttpException(message, status); };
const providerValid = (v: string): v is OAuthProvider => v === 'google' || v === 'github';

@Controller('auth')
export class AuthController {
  constructor(@Inject('PORTFOLIO_SERVICE') private readonly service: Service) {
    migrateAuth(this.service.db);
  }
  private db(): DatabaseSync { return this.service.db; }
  private now() { return Date.now(); }
  private origin() { return process.env.APP_ORIGIN || 'http://localhost:3000'; }
  private secure() { return secureCookieFor(this.origin(), process.env.COOKIE_SECURE); }
  private userAgent(req: Request) { return String(req.headers['user-agent'] || '').slice(0, 300); }
  private ipHash(req: Request) {
    const { createHash } = require('node:crypto') as typeof import('node:crypto');
    const secret = process.env.AUTH_AUDIT_SALT || process.env.ADMIN_PASSWORD || 'portfolio-auth-audit';
    return createHash('sha256').update(secret + ':' + (req.ip || '')).digest('hex');
  }
  private audit(req: Request, event: string, subject?: number, actor?: number, metadata: Record<string, unknown> = {}) {
    this.db().prepare('INSERT INTO auth_events(actor_user_id,subject_user_id,event,ip_hash,user_agent,metadata,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(actor ?? null, subject ?? null, event, this.ipHash(req), this.userAgent(req), JSON.stringify(metadata), this.now());
  }
  private issueSession(req: Request, res: Response, user: { id: number; name: string; email: string; role: 'admin'|'user' }) {
    const old = cookieValue(req);
    if (old) this.db().prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(old));
    const token = newToken(), now = this.now();
    this.db().prepare('INSERT INTO sessions(token_hash,user_id,expires,public_id,created_at,last_seen_at,user_agent,ip_hash,revoked_at) VALUES(?,?,?,?,?,?,?,?,NULL)')
      .run(tokenHash(token), user.id, now + TTL, createOpaqueToken().slice(0, 32), now, now, this.userAgent(req), this.ipHash(req));
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: this.secure(), path: '/', maxAge: TTL });
    this.db().prepare('UPDATE users SET last_login_at=? WHERE id=?').run(new Date(now).toISOString(), user.id);
    this.audit(req, 'session.created', user.id, user.id);
    return { user };
  }
  private current(req: Request) {
    const token = cookieValue(req);
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const user = this.db().prepare("SELECT u.id,u.name,u.email,u.role,u.account_status,s.public_id FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires>? AND s.revoked_at IS NULL AND u.account_status='active'")
      .get(tokenHash(token), this.now()) as { id:number; name:string; email:string; role:'admin'|'user'; account_status:string; public_id:string } | undefined || null;
    if (user) this.db().prepare('UPDATE sessions SET last_seen_at=? WHERE token_hash=?').run(this.now(), tokenHash(token));
    return user;
  }
  private async deliver(to: string, subject: string, url: string, purpose: 'verify_email'|'password_reset') {
    const safeUrl = escapeHtml(url), title = purpose === 'verify_email' ? 'Verify your email address' : 'Reset your password';
    const text = title + '\n\n' + url + '\n\nThis link expires in 30 minutes. If you did not request this, you can ignore this message.';
    const html = '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2>' + title + '</h2><p>Use the secure link below. It expires in 30 minutes.</p><p><a href="' + safeUrl + '">Continue</a></p><p>If you did not request this, ignore this message.</p></div>';
    return sendAuthEmail({ to, subject, text, html });
  }
  private createToken(userId: number, purpose: 'verify_email'|'password_reset') {
    const token = createOpaqueToken(), now = this.now();
    this.db().prepare("DELETE FROM auth_tokens WHERE user_id=? AND purpose=?").run(userId, purpose);
    this.db().prepare('INSERT INTO auth_tokens(id,user_id,purpose,token_hash,expires,created_at,used_at) VALUES(?,?,?,?,?,?,NULL)')
      .run(createOpaqueToken().slice(0,32), userId, purpose, hashOpaqueToken(token), now + 30*60*1000, now);
    return token;
  }
  private isNonProduction() {
    return (process.env.NODE_ENV || 'development') !== 'production';
  }

  @Post('register')
  async register(@Req() req: Request, @Body() body: Record<string, unknown>) {
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = body?.password;
    if (name.length < 2 || name.length > 120 || !validEmail(email) || typeof password !== 'string' || !validPassword(password))
      return fail(400, 'Provide a valid name, email address and password of at least 12 characters.');
    if (this.db().prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(email))
      return fail(409, 'An account already exists with this email.');
    const id = Number(this.db().prepare("INSERT INTO users(name,email,password,role,account_status) VALUES(?,?,?,'user','pending_verification')")
      .run(name, email, await hashPasswordAsync(password)).lastInsertRowid);
    const token = this.createToken(id, 'verify_email');
    const url = this.origin() + '/auth/verify-email?token=' + encodeURIComponent(token);
    try {
      const sent = await this.deliver(email, 'Verify your portfolio account', url, 'verify_email');
      this.audit(req, 'account.registered', id, id, { delivery: sent ? 'sent' : 'not_configured' });
      if (sent) {
        return { ok: true, verificationRequired: true, delivery: 'sent', message: 'Your account is pending email verification. Check your inbox to activate it.' };
      }
      return {
        ok: true,
        verificationRequired: true,
        delivery: 'not_configured',
        message: 'Your account was created, but transactional email is not configured on this server.',
        ...(this.isNonProduction() ? { verifyUrl: url } : {})
      };
    } catch {
      this.audit(req, 'account.registration_email_failed', id, id);
      return { ok: true, verificationRequired: true, delivery: 'failed', message: 'Your account was created, but verification email delivery failed. Contact the administrator.' };
    }
  }

  @Post('verify-email/resend')
  async resendVerification(@Req() req: Request, @Body() body: Record<string, unknown>) {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!validEmail(email)) return fail(400, 'Enter a valid email address.');
    const user = this.db().prepare("SELECT id,email FROM users WHERE email=? COLLATE NOCASE AND account_status='pending_verification'").get(email) as {id:number;email:string}|undefined;
    if (user) {
      const token = this.createToken(user.id, 'verify_email');
      const url = this.origin() + '/auth/verify-email?token=' + encodeURIComponent(token);
      try {
        const sent = await this.deliver(user.email, 'Verify your portfolio account', url, 'verify_email');
        this.audit(req, sent ? 'email_verification.resent' : 'email_verification.not_configured', user.id);
        if (!sent) {
          return {
            ok: true,
            delivery: 'not_configured',
            message: 'Transactional email is not configured on this server.',
            ...(this.isNonProduction() ? { verifyUrl: url } : {})
          };
        }
      }
      catch { this.audit(req, 'email_verification.resend_failed', user.id); return fail(503, 'Verification email could not be delivered.'); }
    }
    return { ok: true, delivery: 'sent', message: 'If the account is pending verification, a new link has been sent.' };
  }

  @Post('verify-email/request')
  async requestVerification(@Req() req: Request) {
    const user = this.current(req);
    if (!user) return fail(401, 'Please sign in.');
    if (user.role === 'admin') return fail(400, 'Administrator email verification must be completed through the configured operator procedure.');
    const token = this.createToken(user.id, 'verify_email');
    const url = this.origin() + '/auth/verify-email?token=' + encodeURIComponent(token);
    try {
      const sent = await this.deliver(user.email, 'Verify your portfolio account', url, 'verify_email');
      this.audit(req, 'email_verification.requested', user.id, user.id);
      return { ok: true, delivery: sent ? 'sent' : 'not_configured' };
    } catch {
      this.audit(req, 'email_verification.delivery_failed', user.id, user.id);
      return fail(503, 'Email delivery is temporarily unavailable.');
    }
  }

  @Post('verify-email/confirm')
  confirmVerification(@Req() req: Request, @Body() body: Record<string, unknown>) {
    const token = typeof body?.token === 'string' ? body.token : '';
    if (!/^[a-f0-9]{64}$/.test(token)) return fail(400, 'Verification link is invalid or expired.');
    const row = this.db().prepare("SELECT id,user_id FROM auth_tokens WHERE token_hash=? AND purpose='verify_email' AND expires>? AND used_at IS NULL")
      .get(hashOpaqueToken(token), this.now()) as {id:string;user_id:number}|undefined;
    if (!row) return fail(400, 'Verification link is invalid or expired.');
    this.db().exec('BEGIN IMMEDIATE');
    try {
      this.db().prepare('UPDATE auth_tokens SET used_at=? WHERE id=? AND used_at IS NULL').run(this.now(), row.id);
      this.db().prepare("UPDATE users SET account_status='active',email_verified_at=? WHERE id=? AND account_status='pending_verification'")
        .run(new Date().toISOString(), row.user_id);
      this.db().prepare("DELETE FROM auth_tokens WHERE user_id=? AND purpose='verify_email'").run(row.user_id);
      this.db().exec('COMMIT');
    } catch (e) { this.db().exec('ROLLBACK'); throw e; }
    this.audit(req, 'email_verification.completed', row.user_id);
    return { ok: true };
  }

  @Post('password/forgot')
  async forgotPassword(@Req() req: Request, @Body() body: Record<string, unknown>) {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!validEmail(email)) return fail(400, 'Enter a valid email address.');
    const user = this.db().prepare("SELECT id,email,account_status FROM users WHERE email=? COLLATE NOCASE AND account_status='active'").get(email) as {id:number;email:string;account_status:string}|undefined;
    if (user) {
      const token = this.createToken(user.id, 'password_reset');
      const url = this.origin() + '/auth/reset-password?token=' + encodeURIComponent(token);
      try {
        const sent = await this.deliver(user.email, 'Reset your portfolio password', url, 'password_reset');
        this.audit(req, 'password_reset.requested', user.id, user.id, { delivery: sent ? 'sent' : 'not_configured' });
      } catch {
        this.audit(req, 'password_reset.delivery_failed', user.id, user.id);
        return fail(503, 'Password recovery email could not be delivered. Please try again later.');
      }
    }
    return { ok: true, message: 'If an active account matches that email, recovery instructions will be sent.' };
  }

  @Post('password/reset')
  async resetPassword(@Req() req: Request, @Body() body: Record<string, unknown>, @Res({passthrough:true}) res: Response) {
    const token = typeof body?.token === 'string' ? body.token : '';
    const password = body?.password;
    if (!/^[a-f0-9]{64}$/.test(token) || typeof password !== 'string' || !validPassword(password))
      return fail(400, 'The recovery link or new password is invalid.');
    const row = this.db().prepare("SELECT id,user_id FROM auth_tokens WHERE token_hash=? AND purpose='password_reset' AND expires>? AND used_at IS NULL")
      .get(hashOpaqueToken(token), this.now()) as {id:string;user_id:number}|undefined;
    if (!row) return fail(400, 'The recovery link is invalid or expired.');
    const passwordHash = await hashPasswordAsync(password);
    this.db().exec('BEGIN IMMEDIATE');
    try {
      const consumed = this.db().prepare("UPDATE auth_tokens SET used_at=? WHERE id=? AND used_at IS NULL AND expires>?")
        .run(this.now(), row.id, this.now());
      if (!consumed.changes) throw new HttpException('The recovery link is invalid or expired.', 400);
      this.db().prepare('UPDATE users SET password=?,password_changed_at=?,failed_login_count=0,locked_until=NULL WHERE id=?')
        .run(passwordHash, new Date().toISOString(), row.user_id);
      this.db().prepare('DELETE FROM sessions WHERE user_id=?').run(row.user_id);
      this.db().prepare('DELETE FROM auth_tokens WHERE user_id=?').run(row.user_id);
      this.db().prepare('DELETE FROM oauth_states WHERE user_id=?').run(row.user_id);
      this.db().exec('COMMIT');
    } catch (e) { this.db().exec('ROLLBACK'); throw e; }
    this.audit(req, 'password_reset.completed', row.user_id);
    res.clearCookie(COOKIE, { httpOnly:true, sameSite:'lax', secure:this.secure(), path:'/' });
    return { ok: true };
  }

  @Get('sessions')
  sessions(@Req() req: Request) {
    const user = this.current(req);
    if (!user) return fail(401, 'Please sign in.');
    const token = cookieValue(req);
    return this.db().prepare('SELECT public_id,created_at,last_seen_at,user_agent,ip_hash,expires FROM sessions WHERE user_id=? AND revoked_at IS NULL AND expires>? ORDER BY created_at DESC')
      .all(user.id, this.now()).map((s: any) => ({ ...s, current: s.public_id === user.public_id, ip_hash: undefined }));
  }

  @Post('sessions/revoke-others')
  revokeOtherSessions(@Req() req: Request, @Res({passthrough:true}) res: Response) {
    const user = this.current(req);
    if (!user) return fail(401, 'Please sign in.');
    const token = cookieValue(req);
    this.db().prepare('DELETE FROM sessions WHERE user_id=? AND token_hash!=?').run(user.id, tokenHash(token));
    this.audit(req, 'sessions.revoked_others', user.id, user.id);
    return { ok: true };
  }

  @Post('sessions/revoke/:id')
  revokeSession(@Req() req: Request, @Res({passthrough:true}) res: Response, @Param('id') id: string) {
    const user = this.current(req);
    if (!user) return fail(401, 'Please sign in.');
    const target = this.db().prepare('SELECT public_id,token_hash FROM sessions WHERE public_id=? AND user_id=?').get(id, user.id) as {public_id:string;token_hash:string}|undefined;
    if (!target) return fail(404, 'Session not found.');
    this.db().prepare('DELETE FROM sessions WHERE public_id=? AND user_id=?').run(id, user.id);
    this.audit(req, 'session.revoked', user.id, user.id, { session_id: id });
    if (target.token_hash === tokenHash(cookieValue(req))) res.clearCookie(COOKIE, { httpOnly:true, sameSite:'lax', secure:this.secure(), path:'/' });
    return { ok: true };
  }

  @Get('providers')
  providers(@Req() req: Request) {
    const user = this.current(req);
    if (!user) return fail(401, 'Please sign in.');
    return this.db().prepare('SELECT provider,email,created_at FROM oauth_accounts WHERE user_id=? ORDER BY provider').all(user.id);
  }

  @Get('events')
  events(@Req() req: Request) {
    const user = this.current(req);
    if (!user) return fail(401, 'Please sign in.');
    return this.db().prepare('SELECT id,event,metadata,created_at FROM auth_events WHERE subject_user_id=? ORDER BY id DESC LIMIT 50').all(user.id);
  }

  @Get('oauth/:provider/start')
  oauthStart(@Req() req: Request, @Res() res: Response, @Param('provider') providerRaw: string) {
    if (!providerValid(providerRaw)) return fail(404, 'OAuth provider not found.');
    const provider = providerRaw;
    const user = this.current(req);
    const intent = req.query.intent === 'link' ? 'link' : 'login';
    if (intent === 'link' && !user) return fail(401, 'Sign in before linking an account.');
    if (intent === 'login' && user) return res.redirect(303, user.role === 'admin' ? '/admin/dashboard' : '/user/dashboard');
    const state = createOpaqueToken(), verifier = createPkceVerifier(), now = this.now();
    this.db().prepare('DELETE FROM oauth_states WHERE expires<=?').run(now);
    this.db().prepare('INSERT INTO oauth_states(state_hash,provider,intent,code_verifier,user_id,session_token_hash,expires,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(hashOpaqueToken(state), provider, intent, verifier, user?.id ?? null, user ? tokenHash(cookieValue(req)) : null, now+10*60*1000, now);
    const url = buildOAuthAuthorizationUrl(provider, state, pkceChallenge(verifier), oauthRedirectUri(provider, this.origin()));
    return res.redirect(302, url);
  }

  @Get('oauth/:provider/callback')
  async oauthCallback(@Req() req: Request, @Res() res: Response, @Param('provider') providerRaw: string) {
    if (!providerValid(providerRaw)) return fail(404, 'OAuth provider not found.');
    const provider = providerRaw, state = typeof req.query.state === 'string' ? req.query.state : '', code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!/^[a-f0-9]{64}$/.test(state) || !code) return res.redirect(303, '/user/login?error=oauth_failed');
    const saved = this.db().prepare('SELECT * FROM oauth_states WHERE state_hash=? AND provider=? AND expires>?').get(hashOpaqueToken(state), provider, this.now()) as any;
    if (!saved) return res.redirect(303, '/user/login?error=oauth_expired');
    this.db().prepare('DELETE FROM oauth_states WHERE state_hash=?').run(hashOpaqueToken(state));
    try {
      if (saved.intent === 'link' && (!this.current(req) || this.current(req)?.id !== saved.user_id || tokenHash(cookieValue(req)) !== saved.session_token_hash))
        return res.redirect(303, '/user/security?error=session_changed');
      const redirect = oauthRedirectUri(provider, this.origin());
      const accessToken = await exchangeOAuthCode(provider, code, saved.code_verifier, redirect);
      const identity = await fetchOAuthIdentity(provider, accessToken);
      const linked = this.db().prepare('SELECT user_id FROM oauth_accounts WHERE provider=? AND provider_user_id=?').get(provider, identity.providerUserId) as {user_id:number}|undefined;
      let userId: number;
      if (saved.intent === 'link') {
        if (linked && linked.user_id !== saved.user_id) return res.redirect(303, '/user/security?error=provider_linked');
        userId = Number(saved.user_id);
        this.db().prepare('INSERT OR IGNORE INTO oauth_accounts(user_id,provider,provider_user_id,email,created_at) VALUES(?,?,?,?,?)').run(userId, provider, identity.providerUserId, identity.email, this.now());
        this.audit(req, 'oauth.account_linked', userId, userId, { provider });
        return res.redirect(303, '/user/security?linked=' + provider);
      }
      if (linked) userId = linked.user_id;
      else {
        const existing = this.db().prepare('SELECT id,account_status FROM users WHERE email=? COLLATE NOCASE').get(identity.email) as {id:number;account_status:string}|undefined;
        if (existing) {
          if (existing.account_status !== 'active') return res.redirect(303, '/user/login?error=account_unavailable');
          return res.redirect(303, '/user/login?error=link_provider_first');
        }
        const inserted = this.db().prepare("INSERT INTO users(name,email,password,role,account_status,email_verified_at) VALUES(?,?,?,'user','active',?)")
          .run(identity.name, identity.email, await hashPasswordAsync(createOpaqueToken()), new Date().toISOString());
        userId = Number(inserted.lastInsertRowid);
        this.db().prepare('INSERT INTO oauth_accounts(user_id,provider,provider_user_id,email,created_at) VALUES(?,?,?,?,?)').run(userId, provider, identity.providerUserId, identity.email, this.now());
      }
      const user = this.db().prepare("SELECT id,name,email,role FROM users WHERE id=? AND account_status='active'").get(userId) as any;
      if (!user) return res.redirect(303, '/user/login?error=account_unavailable');
      this.issueSession(req, res, user);
      this.audit(req, 'oauth.login', userId, userId, { provider });
      return res.redirect(303, user.role === 'admin' ? '/admin/dashboard' : '/user/dashboard');
    } catch {
      this.audit(req, 'oauth.failure', undefined, undefined, { provider });
      return res.redirect(303, '/user/login?error=oauth_failed');
    }
  }

  @Get('admin/audit')
  adminAudit(@Req() req: Request) {
    const admin = this.current(req);
    if (!admin || admin.role !== 'admin') return fail(403, 'Administrator access required.');
    return this.db().prepare('SELECT id,actor_user_id,subject_user_id,event,metadata,created_at FROM auth_events ORDER BY id DESC LIMIT 200').all();
  }

  @Post('admin/users/:id/status')
  setAccountStatus(@Req() req: Request, @Body() body: Record<string, unknown>, @Param('id') idRaw: string) {
    const admin = this.current(req);
    if (!admin || admin.role !== 'admin') return fail(403, 'Administrator access required.');
    const id = Number(idRaw), status = body?.status;
    if (!Number.isSafeInteger(id) || id < 1 || !['active','suspended','disabled'].includes(String(status))) return fail(400, 'Invalid account status.');
    if (id === admin.id) return fail(400, 'You cannot change your own account status.');
    const target = this.db().prepare('SELECT id,role FROM users WHERE id=?').get(id) as {id:number;role:string}|undefined;
    if (!target || target.role !== 'user') return fail(404, 'User account not found.');
    this.db().prepare('UPDATE users SET account_status=? WHERE id=?').run(String(status), id);
    if (status !== 'active') this.db().prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    this.audit(req, 'account.status_changed', id, admin.id, { status });
    return { ok: true };
  }
}
