'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

type Step = 'email' | 'twofa' | 'newpw' | 'done';

export default function ForgotPasswordForm() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [mode, setMode] = useState<'email' | 'totp' | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function startSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/auth/forgot-password/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const j = (await r.json().catch(() => ({}))) as {
        needs_2fa?: boolean;
        mode?: 'email' | 'totp';
      };
      if (!j.needs_2fa) {
        // Generic response — don't reveal whether the email is registered.
        setErr(
          'If this email is registered AND has 2FA enabled, a code has been issued. ' +
          'Otherwise, ask your superadmin to reset your password directly.',
        );
        return;
      }
      setMode(j.mode ?? 'email');
      setStep('twofa');
    } finally {
      setBusy(false);
    }
  }

  async function twofaSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/auth/forgot-password/verify-2fa', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (!r.ok) {
        setErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setStep('newpw');
    } finally {
      setBusy(false);
    }
  }

  async function pwSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (pw !== pw2) {
      setErr('Passwords do not match.');
      return;
    }
    if (pw.length < 12) {
      setErr('Password must be at least 12 characters.');
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/auth/forgot-password/set-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: pw }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (!r.ok) {
        setErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setStep('done');
      setTimeout(() => router.push('/login'), 2500);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      {step === 'email' && (
        <form onSubmit={startSubmit}>
          <label>
            <span>Email</span>
            <input
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
              disabled={busy}
            />
          </label>
          {err && <p className="small dim" style={{ marginTop: 8 }}>{err}</p>}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={busy || !email}>
              {busy ? 'Checking…' : 'Continue'}
            </button>
            <Link className="btn secondary" href="/login">Back to sign in</Link>
          </div>
        </form>
      )}

      {step === 'twofa' && (
        <form onSubmit={twofaSubmit}>
          <p className="small dim" style={{ marginTop: 0 }}>
            {mode === 'totp'
              ? 'Open your authenticator app and enter the current 6-digit code.'
              : 'Enter the 6-digit code we just emailed you.'}
          </p>
          <label>
            <span>Code</span>
            <input
              className="input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6,8}"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
              required
              autoComplete="one-time-code"
              autoFocus
              disabled={busy}
              style={{ fontFamily: 'monospace', letterSpacing: '0.2em' }}
              maxLength={8}
            />
          </label>
          {err && <p className="error small" style={{ marginTop: 8 }}>{err}</p>}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={busy || code.length < 6}>
              {busy ? 'Verifying…' : 'Verify code'}
            </button>
            <button className="btn secondary" type="button" disabled={busy} onClick={() => { setStep('email'); setCode(''); setErr(null); }}>
              Start over
            </button>
          </div>
        </form>
      )}

      {step === 'newpw' && (
        <form onSubmit={pwSubmit}>
          <p className="small dim" style={{ marginTop: 0 }}>
            Pick a new password. Minimum 12 characters. Mix letters, digits, and a symbol — your password manager can generate a strong one.
          </p>
          <label>
            <span>New password</span>
            <input
              className="input"
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              required
              minLength={12}
              autoComplete="new-password"
              autoFocus
              disabled={busy}
            />
          </label>
          <label>
            <span>Confirm new password</span>
            <input
              className="input"
              type="password"
              value={pw2}
              onChange={(e) => setPw2(e.target.value)}
              required
              minLength={12}
              autoComplete="new-password"
              disabled={busy}
            />
          </label>
          {err && <p className="error small" style={{ marginTop: 8 }}>{err}</p>}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={busy || pw.length < 12}>
              {busy ? 'Saving…' : 'Set new password'}
            </button>
          </div>
        </form>
      )}

      {step === 'done' && (
        <p style={{ color: 'var(--ok, #070)' }}>
          Password updated. Redirecting to sign in…
        </p>
      )}
    </div>
  );
}
