'use client';

import { signIn } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale/types';
import TwoFactorStep from './TwoFactorStep';

/**
 * Open-redirect guard for post-login navigation. Treat `next` as untrusted
 * input from the URL: only allow same-origin relative paths, never absolute
 * URLs, protocol-relative URLs (`//evil.com`), Windows-style protocol-relative
 * (`/\evil.com`), or anything that smuggles a scheme via a colon before the
 * first slash.
 */
function safeNextPath(raw: string | null): string {
  if (!raw) return '/dashboard';
  if (typeof raw !== 'string' || raw.length === 0) return '/dashboard';
  if (!raw.startsWith('/')) return '/dashboard';
  if (raw.startsWith('//')) return '/dashboard';
  if (raw.includes('\\')) return '/dashboard';
  // A colon before the first '/' would be a scheme like `javascript:` —
  // raw already starts with '/', so any ':' anywhere ahead of the next '/'
  // is suspicious. Only reject `:` in the FIRST path segment to keep query
  // strings (which can legitimately contain ':') working.
  const firstSlashAfter0 = raw.indexOf('/', 1);
  const firstSegmentEnd = firstSlashAfter0 === -1 ? raw.length : firstSlashAfter0;
  if (raw.slice(0, firstSegmentEnd).includes(':')) return '/dashboard';
  return raw;
}

/**
 * Stage 2 login flow:
 *   step='password' — user enters email + password. We POST to
 *     /api/auth/password-step; on OK we get ff_pw_ok cookie + {needs_2fa}.
 *   step='twofa'    — user enters 6-digit code. TwoFactorStep posts to
 *     /api/auth/2fa/verify, which mints ff_2fa_ok. We then call
 *     signIn('credentials') which consumes both cookies in authorize().
 *
 * If needs_2fa is false, we skip the twofa step entirely and go straight
 * to signIn after password step.
 */
export default function LoginForm({
  brand,
  subtitleOverride,
  strings,
}: {
  brand: string;
  /** v0.0.14 — optional operator-set tagline from AppSettings. When set,
   *  replaces the default i18n subtitle. */
  subtitleOverride?: string;
  strings: UIStrings['login'];
}) {
  const router = useRouter();
  const search = useSearchParams();
  const [step, setStep] = useState<'password' | 'twofa'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expiresAt, setExpiresAt] = useState<string>('');
  const [twofaMode, setTwofaMode] = useState<'email' | 'totp'>('email');

  const [lastLogin, setLastLogin] = useState<
    { last_login_at: string | null; last_login_ip_masked: string | null; unfamiliar: boolean } | null
  >(null);

  useEffect(() => {
    if (step !== 'twofa') return;
    fetch('/api/auth/last-login')
      .then((r) => (r.ok ? r.json() : null))
      .then(setLastLogin)
      .catch(() => undefined);
  }, [step]);

  async function completeSignIn() {
    // Re-run NextAuth signIn — authorize() now sees ff_2fa_ok and succeeds.
    const res = await signIn('credentials', {
      email,
      password,
      redirect: false,
    });
    if (res?.error) {
      setErr(strings.postTwofaFailure);
      setStep('password');
      return;
    }
    const next = safeNextPath(search.get('callbackUrl'));
    router.push(next);
    router.refresh();
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/auth/password-step', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (r.status === 429) {
        setErr(strings.tooManyAttempts);
        return;
      }
      if (!r.ok) {
        setErr(strings.invalidCreds);
        return;
      }
      const j = (await r.json()) as { needs_2fa: boolean; mode?: 'email' | 'totp' | null };
      if (!j.needs_2fa) {
        // No 2FA required: go straight to signIn.
        await completeSignIn();
        return;
      }
      const mode: 'email' | 'totp' = j.mode === 'totp' ? 'totp' : 'email';
      setTwofaMode(mode);
      // v0.0.65 — TOTP users skip the email challenge entirely. They read
      // the code from their authenticator app instead.
      if (mode === 'email') {
        const chal = await fetch('/api/auth/2fa/challenge', { method: 'POST' });
        if (!chal.ok) {
          setErr(strings.signInCodeFailed);
          return;
        }
        const cj = (await chal.json()) as { expires_at: string };
        setExpiresAt(cj.expires_at);
      } else {
        setExpiresAt('');
      }
      setStep('twofa');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        minHeight: '100vh',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div className="card" style={{ width: 380, maxWidth: '100%' }}>
        <h1>{brand}</h1>
        <p className="dim small">{subtitleOverride ?? strings.subtitle}</p>

        {step === 'password' && (
          <form onSubmit={submitPassword}>
            <label>
              <span>{strings.email}</span>
              <input
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
              />
            </label>
            <label>
              <span>{strings.password}</span>
              <input
                className="input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </label>
            {err && <p className="error small">{err}</p>}
            <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <button className="btn" type="submit" disabled={busy}>
                {busy ? strings.submitting : strings.submit}
              </button>
              <a href="/forgot-password" className="small dim" style={{ textDecoration: 'underline' }}>
                {strings.forgot}
              </a>
            </div>
          </form>
        )}

        {step === 'twofa' && (
          <>
            {lastLogin?.last_login_at && (
              <div
                className="card"
                style={{
                  background: lastLogin.unfamiliar ? '#fff7ed' : '#f1f5f9',
                  border: lastLogin.unfamiliar ? '1px solid #fdba74' : '1px solid #cbd5e1',
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <p className="small" style={{ margin: 0 }}>
                  {strings.lastLogin}: {formatLastLogin(lastLogin.last_login_at)} UTC
                  {lastLogin.last_login_ip_masked ? ` ${strings.from} ${lastLogin.last_login_ip_masked}` : ''}
                  {lastLogin.unfamiliar ? ` — ${strings.unfamiliarIp} ⚠️` : ''}
                </p>
              </div>
            )}
            <TwoFactorStep mode={twofaMode} initialExpiresAt={expiresAt} onVerified={completeSignIn} />
          </>
        )}
      </div>
    </div>
  );
}

function formatLastLogin(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toISOString().replace('T', ' ').slice(0, 16);
  } catch {
    return iso;
  }
}
