'use client';

import { useEffect, useState } from 'react';

/**
 * Stage 2 (v0.2.3) — the "enter your 6-digit code" step of the login flow.
 *
 * Props:
 *   initialExpiresAt — ISO timestamp from /api/auth/2fa/challenge.
 *   onVerified       — callback fired once /api/auth/2fa/verify returns 200.
 *
 * The parent LoginForm then calls NextAuth signIn('credentials', …), which
 * re-runs authorize() — this time with the ff_2fa_ok cookie in the request
 * headers, so authorize() lets the user in.
 */
export default function TwoFactorStep({
  initialExpiresAt,
  onVerified,
}: {
  initialExpiresAt: string;
  onVerified: () => Promise<void> | void;
}) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expiresAt, setExpiresAt] = useState(initialExpiresAt);
  const [remaining, setRemaining] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(60);

  // TTL countdown.
  useEffect(() => {
    const tick = () => {
      setRemaining(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  // Resend cooldown.
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setInterval(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(id);
  }, [resendCooldown]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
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

  return (
    <form onSubmit={submit}>
      <label>
        <span>Email sign-in code</span>
        <input
          className="input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          autoFocus
          autoComplete="one-time-code"
        />
      </label>
      <p className="small dim" style={{ marginTop: 4 }}>
        We emailed a 6-digit code. {remaining > 0 ? `Expires in ${formatSec(remaining)}.` : 'Code has expired — click resend.'}
      </p>
      {err && <p className="error small">{err}</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button className="btn" type="submit" disabled={busy || code.length !== 6}>
          {busy ? 'Verifying…' : 'Sign in'}
        </button>
        <button
          className="btn secondary"
          type="button"
          onClick={resend}
          disabled={resendCooldown > 0}
        >
          {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
        </button>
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
      return 'That code did not match. Check the email and try again.';
    case 'expired':
      return 'The code expired. Click "Resend code".';
    case 'too_many_attempts':
      return 'Too many wrong attempts. Click "Resend code" to issue a fresh one.';
    case 'no_pending_login':
      return 'Your pending-login session expired. Go back and enter your password again.';
    case 'rate_limited':
      return 'Too many requests from your IP. Wait a minute and try again.';
    default:
      return 'Could not verify the code.';
  }
}
