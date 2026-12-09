'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ShieldCheck, UserRound, ArrowRight } from 'lucide-react';
import { api, type User } from '@/lib/api';

const GENERIC_LOGIN_ERROR = 'Invalid credentials or incorrect login portal.';

export default function Auth({ role, register = false }: { role: 'admin' | 'user'; register?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastEmailAttempt, setLastEmailAttempt] = useState('');
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNotice, setResendNotice] = useState('');
  const [resendError, setResendError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    setResendNotice('');
    setResendError('');

    try {
      if (register) {
        const result = await api<{ ok: boolean; message: string; verifyUrl?: string }>('/auth/register', {
          method: 'POST',
          body: JSON.stringify(values),
        });
        setNotice(result.verifyUrl ? `${result.message} Open this verification link: ${result.verifyUrl}` : result.message);
        form.reset();
        setBusy(false);
      } else {
        setLastEmailAttempt(String(values.email ?? '').trim());
        const { user } = await api<{ user: User }>('/auth/login/' + role, {
          method: 'POST',
          body: JSON.stringify(values),
        });
        window.location.assign(user.role === 'admin' ? '/admin/dashboard' : '/user/dashboard');
      }
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function resendVerificationEmail() {
    if (!lastEmailAttempt) {
      setResendError('Enter your email and try signing in first.');
      return;
    }
    setResendBusy(true);
    setResendError('');
    setResendNotice('');
    try {
      const result = await api<{ ok: boolean; message: string; verifyUrl?: string }>('/auth/verify-email/resend', {
        method: 'POST',
        body: JSON.stringify({ email: lastEmailAttempt }),
      });
      setResendNotice(result.verifyUrl ? `${result.message} Open this verification link: ${result.verifyUrl}` : result.message);
    } catch (e) {
      setResendError((e as Error).message);
    } finally {
      setResendBusy(false);
    }
  }

  const canShowVerificationHelp =
    !register &&
    role === 'user' &&
    (error === GENERIC_LOGIN_ERROR || error.toLowerCase().includes('verify your email'));
  const Icon = role === 'admin' ? ShieldCheck : UserRound;

  return (
    <section className="shell section">
      <div className="mx-auto max-w-md">
        <div className="mb-10 text-center">
          <div className="mb-5 inline-grid size-14 place-items-center rounded-2xl bg-stone-900 text-stone-50">
            <Icon size={26} />
          </div>
          <h1 className="serif mb-3 text-5xl">
            {register ? 'Create account' : role === 'admin' ? 'Admin access' : 'Welcome back'}
            <span className="dot">.</span>
          </h1>
          <p className="muted text-sm">
            {register
              ? 'Create your personal workspace.'
              : role === 'admin'
                ? 'Restricted area. Administrator credentials required.'
                : 'Sign in to access your dashboard.'}
          </p>
        </div>

        <form className="card grid gap-4 rounded-3xl! p-8!" onSubmit={submit}>
          {register && (
            <label className="label">
              Full name
              <input className="field" name="name" required minLength={2} maxLength={120} autoComplete="name" />
            </label>
          )}
          <label className="label">
            Email address
            <input className="field" name="email" type="email" required maxLength={254} autoComplete="email" />
          </label>
          <label className="label">
            Password
            <input
              className="field"
              name="password"
              type="password"
              required
              minLength={register ? 12 : 1}
              maxLength={128}
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </label>
          {register && (
            <p className="muted text-xs">
              Use at least 12 characters. A verification link will be sent to your email. Your account becomes active after verification.
            </p>
          )}
          {error && <p role="alert" className="error">{error}</p>}
          {canShowVerificationHelp && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm">
              <p className="muted">
                If you just created your account, verify your email first, then sign in again.
              </p>
              <button type="button" className="btn secondary mt-3" disabled={resendBusy} onClick={resendVerificationEmail}>
                {resendBusy ? 'Sending…' : 'Resend verification email'}
              </button>
              {resendError && <p role="alert" className="error mt-2">{resendError}</p>}
              {resendNotice && <p role="status" className="success mt-2">{resendNotice}</p>}
            </div>
          )}
          {notice && <p role="status" className="success">{notice}</p>}
          <button className="btn primary mt-2" disabled={busy}>
            {busy ? 'Please wait…' : register ? 'Create account' : role === 'admin' ? 'Access dashboard' : 'Sign in'} <ArrowRight size={17} />
          </button>
          {!register && role === 'user' && (
            <Link className="text-sm text-brand-700" href="/auth/forgot-password">
              Forgot your password?
            </Link>
          )}
        </form>

        {!register && role === 'user' && (
          <div className="mt-4 grid gap-3">
            <a className="btn secondary justify-center" href="/api/auth/oauth/google/start">Continue with Google</a>
            <a className="btn secondary justify-center" href="/api/auth/oauth/github/start">Continue with GitHub</a>
          </div>
        )}

        <div className="mt-6 grid gap-3 text-center text-sm">
          {role === 'user' && (
            <Link className="text-brand-700" href={register ? '/user/login' : '/user/register'}>
              {register ? 'Already registered? Sign in' : 'New here? Create an account'}
            </Link>
          )}
          <Link href={role === 'admin' ? '/user/login' : '/admin/login'} className="muted">
            {role === 'admin' ? 'Go to user login' : 'Go to admin login'}
          </Link>
        </div>
      </div>
    </section>
  );
}
