'use client';

import { useEffect, useState } from 'react';

/**
 * Login-time 2FA step.
 *
 * mode='email'  — Stage 2 (v0.2.3) email-OTP flow. Issues + verifies via
 *                 /api/auth/2fa/challenge + /api/auth/2fa/verify. Shows
 *                 countdown + resend button. Requires SMTP configured on
 *                 the admin VM.
 * mode='totp'   — v0.0.65 TOTP flow. Verifies via /api/auth/2fa/totp/verify.
 *                 No challenge issuance (the code lives in the user's
 *                 authenticator app), no countdown, no resend. Recovery
 *                 codes are accepted as a fallback (XXXXX-XXXXX shape).
 *
 * Both paths mint ff_2fa_ok on success. The parent LoginForm then re-runs
 * NextAuth signIn — authorize() consumes the cookie and lets the user in.
 */
export default function TwoFactorStep({
  mode,
  initialExpiresAt,
  onVerified,
}: {
  mode: 'email' | 'totp';
  initialExpiresAt: string;
  onVerified: () => Promise<void> | void;
}) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expiresAt, setExpiresAt] = useState(initialExpiresAt);
  const [remaining, setRemaining] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(60);

  // TTL countdown — email mode only.
  useEffect(() => {
    if (mode !== 'email' || !expiresAt) return;
    const tick = () => {
      setRemaining(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt, mode]);

  // Resend cooldown — email mode only.
  useEffect(() => {
    if (mode !== 'email') return;
    if (resendCooldown <= 0) return;
    const id = setInterval(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [resendCooldown, mode]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (mode === 'totp') {
        const trimmed = code.trim();
        const isRecovery = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/.test(trimmed);
        const r = await fetch('/api/auth/2fa/totp/verify', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: trimmed, kind: isRecovery ? 'recovery' : 'totp' }),
        });
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          setErr(humanError(j.error));
          return;
        }
        await onVerified();
        return;
      }
      const r = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setErr(humanError(j.error));
        return;
      }
      await onVerified();
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (resendCooldown > 0) return;
    setErr(null);
    const r = await fetch('/api/auth/2fa/challenge', { method: 'POST' });
    if (!r.ok) {
      setErr('Could not send a new code — try again in a minute.');
      return;
    }
    const j = (await r.json()) as { expires_at: string };
    setExpiresAt(j.expires_at);
    setResendCooldown(60);
  }

  const isTotp = mode === 'totp';
  // Submit disabled rule: TOTP accepts a 6-digit code OR a 5-5 recovery
  // code (11 chars including dash). Email accepts only 6 digits.
  const submitDisabled = isTotp
    ? busy || (code.trim().length !== 6 && code.trim().length !== 11)
    : busy || code.length !== 6;

  return (
    <form onSubmit={submit}>
      <label>
        <span>{isTotp ? 'Authenticator code' : 'Email sign-in code'}</span>
        <input
          className="input"
          type="text"
          inputMode={isTotp ? 'text' : 'numeric'}
          pattern={isTotp ? undefined : '[0-9]{6}'}
          maxLength={isTotp ? 11 : 6}
          required
          value={code}
          onChange={(e) =>
            setCode(
              isTotp
                ? e.target.value.replace(/[^A-Za-z0-9-]/g, '').slice(0, 11)
                : e.target.value.replace(/\D/g, '').slice(0, 6),
            )
          }
          autoFocus
          autoComplete="one-time-code"
          style={isTotp ? { fontFamily: 'monospace', letterSpacing: '0.15em' } : undefined}
        />
      </label>
      <p className="small dim" style={{ marginTop: 4 }}>
        {isTotp
          ? 'Open Google Authenticator (or any TOTP app) and enter the current 6-digit code. Lost your device? Enter a XXXXX-XXXXX recovery code instead.'
          : `We emailed a 6-digit code. ${remaining > 0 ? `Expires in ${formatSec(remaining)}.` : 'Code has expired — click resend.'}`}
      </p>
      {err && <p className="error small">{err}</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button className="btn" type="submit" disabled={submitDisabled}>
          {busy ? 'Verifying…' : 'Sign in'}
        </button>
        {!isTotp && (
          <button
            className="btn secondary"
            type="button"
            onClick={resend}
            disabled={resendCooldown > 0}
          >
            {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
          </button>
        )}
      </div>
    </form>
  );
}

function formatSec(s: number): string {
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function humanError(code?: string): string {
  switch (code) {
    case 'bad_code':
    case 'invalid_code':
      return 'That code did not match. Check your authenticator app and try again.';
    case 'expired':
      return 'The code expired. Click "Resend code".';
    case 'too_many_attempts':
      return 'Too many wrong attempts. Click "Resend code" to issue a fresh one.';
    case 'no_pending_login':
    case 'pw_step_required':
      return 'Your pending-login session expired. Go back and enter your password again.';
    case 'rate_limited':
      return 'Too many requests from your IP. Wait a minute and try again.';
    default:
      return 'Could not verify the code.';
  }
}
