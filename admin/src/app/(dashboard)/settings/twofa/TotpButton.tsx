'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * P2.1 (v0.0.23) — TOTP enrollment UI.
 *
 * Three-phase UX:
 *   idle      → "Switch to authenticator app" POSTs {action:'begin'} and
 *               surfaces QR + base32 secret + 10 recovery codes.
 *   verifying → user types the first 6-digit code from their app; we POST
 *               {action:'confirm'}; on success router.refresh().
 *   enabled   → "Disable" requires re-typing the password (calls /disable).
 */
export default function TotpButton({
  enabled,
  mode,
  strings,
}: {
  enabled: boolean;
  mode: 'email' | 'totp';
  strings: Strings;
}) {
  const s = strings;
  const router = useRouter();
  const [phase, setPhase] = useState<'idle' | 'password' | 'verifying' | 'disable_confirm'>('idle');
  const [data, setData] = useState<{
    secret_base32: string;
    otpauth_url: string;
    qr_data_url: string;
    recovery_codes: string[];
  } | null>(null);
  const [code, setCode] = useState('');
  const [pwd, setPwd] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function begin() {
    if (!pwd) { setPhase('password'); return; }
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/auth/2fa/totp/enroll', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'begin', current_password: pwd }),
      });
      const j = (await r.json()) as
        | { secret_base32: string; otpauth_url: string; qr_data_url: string; recovery_codes: string[] }
        | { error?: string };
      if (!r.ok || !('secret_base32' in j)) {
        setErr(('error' in j && j.error === 'wrong_password')
          ? s.settingsTwofaWrongPasswordTotp
          : (('error' in j && j.error) || s.settingsTwofaCouldNotStart));
        return;
      }
      setData(j);
      setPhase('verifying');
      setPwd('');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/auth/2fa/totp/enroll', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'confirm', code }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setErr(j.error ?? s.settingsTwofaCodeMismatchTotp);
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/auth/2fa/totp/disable', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ current_password: pwd }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setErr(j.error ?? s.settingsTwofaTotpDisableFailed);
        return;
      }
      setPhase('idle');
      setPwd('');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  // ALREADY ENABLED in TOTP mode → show disable affordance.
  if (enabled && mode === 'totp') {
    if (phase === 'disable_confirm') {
      return (
        <div className="card" style={{ background: 'rgba(220,38,38,0.04)', borderColor: 'rgba(220,38,38,0.3)' }}>
          <p className="small" style={{ marginBottom: 8 }}>
            <strong>{s.settingsTwofaTotpDisableTitle}</strong> {s.settingsTwofaTotpDisablePrompt}
          </p>
          <input
            className="input"
            type="password"
            placeholder={s.settingsTwofaCurrentPasswordPlaceholder}
            value={pwd}
            onChange={(e) => setPwd(e.target.value)}
            autoComplete="current-password"
          />
          {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}
          <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
            <button className="btn" onClick={disable} disabled={busy || pwd.length < 4}>
              {busy ? s.settingsTwofaTotpDisablingBtn : s.settingsTwofaTotpDisableBtn}
            </button>
            <button className="btn btn-outline" onClick={() => { setPhase('idle'); setPwd(''); setErr(null); }}>
              {s.settingsTwofaCancelBtn}
            </button>
          </div>
        </div>
      );
    }
    return (
      <div>
        <p className="small" style={{ marginBottom: 8 }}>
          <span style={{ color: '#16a34a' }}>{s.settingsTwofaTotpEnabledLabel}</span>{s.settingsTwofaTotpEnabledDesc}
        </p>
        <button className="btn btn-outline" onClick={() => setPhase('disable_confirm')}>
          {s.settingsTwofaTotpDisableBtn}
        </button>
      </div>
    );
  }

  // VERIFYING: just got QR + recovery codes back, prompting first code.
  if (phase === 'verifying' && data) {
    return (
      <div>
        <p className="small" style={{ marginBottom: 12 }}>
          {s.settingsTwofaTotpStep1}
        </p>
        <img
          src={data.qr_data_url}
          alt={s.settingsTwofaTotpScanAlt}
          style={{ width: 200, height: 200, borderRadius: 8, border: '1px solid var(--border)', background: '#fff' }}
        />
        <details style={{ margin: '8px 0', fontSize: '0.875rem' }}>
          <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>
            {s.settingsTwofaTotpCannotScan}
          </summary>
          <code style={{ display: 'block', padding: '8px 10px', background: 'var(--light)', borderRadius: 6, marginTop: 6, fontSize: '0.8125rem', wordBreak: 'break-all' }}>
            {data.secret_base32}
          </code>
        </details>

        <p className="small" style={{ marginTop: 16, marginBottom: 8 }}>
          {s.settingsTwofaTotpStep2}
        </p>
        <pre style={{
          background: '#0F172A', color: '#E2E8F0', padding: '12px 16px', borderRadius: 8,
          fontSize: '0.875rem', lineHeight: 1.7, fontFamily: '"SF Mono", Menlo, ui-monospace, monospace',
        }}>
          {data.recovery_codes.join('\n')}
        </pre>
        <button
          className="btn btn-outline"
          style={{ marginTop: 4 }}
          onClick={() => {
            const blob = new Blob(
              [`WECO TOTP recovery codes\n\nGenerated: ${new Date().toISOString()}\n\n${data.recovery_codes.join('\n')}\n`],
              { type: 'text/plain' },
            );
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'weco-totp-recovery.txt';
            a.click();
            URL.revokeObjectURL(a.href);
          }}
        >
          {s.settingsTwofaTotpDownloadTxt}
        </button>

        <p className="small" style={{ marginTop: 16, marginBottom: 8 }}>
          {s.settingsTwofaTotpStep3}
        </p>
        <input
          className="input"
          inputMode="numeric"
          pattern="[0-9 ]*"
          maxLength={7}
          placeholder="123 456"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}
        <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
          <button className="btn" onClick={confirm} disabled={busy || code.replace(/\s/g, '').length !== 6}>
            {busy ? s.settingsTwofaTotpVerifyingBtn : s.settingsTwofaTotpConfirmBtn}
          </button>
          <button className="btn btn-outline" onClick={() => { setPhase('idle'); setData(null); setCode(''); setErr(null); }}>
            {s.settingsTwofaCancelBtn}
          </button>
        </div>
      </div>
    );
  }

  // PASSWORD-RECONFIRM — required before generating a TOTP secret to stop a
  // stolen-cookie attacker from enrolling THEIR authenticator + grabbing the
  // recovery codes (would lock the real owner out of their own account).
  if (phase === 'password') {
    return (
      <div className="card" style={{ background: 'var(--light)' }}>
        <p className="small" style={{ marginBottom: 8 }}>
          {s.settingsTwofaPasswordPrompt}
        </p>
        <input
          className="input"
          type="password"
          placeholder={s.settingsTwofaCurrentPasswordPlaceholder}
          value={pwd}
          onChange={(e) => setPwd(e.target.value)}
          autoComplete="current-password"
        />
        {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}
        <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
          <button className="btn" onClick={begin} disabled={busy || pwd.length < 4}>
            {busy ? s.settingsTwofaTotpVerifyingBtn : s.settingsTwofaContinueBtn}
          </button>
          <button className="btn btn-outline" onClick={() => { setPhase('idle'); setPwd(''); setErr(null); }}>
            {s.settingsTwofaCancelBtn}
          </button>
        </div>
      </div>
    );
  }

  // IDLE — offer to switch from email-2FA (or first-time enrol) to TOTP.
  return (
    <div>
      <p className="small" style={{ marginBottom: 8 }}>
        {s.settingsTwofaTotpIdleDescription}
      </p>
      <button className="btn" onClick={() => setPhase('password')} disabled={busy}>
        {busy ? s.settingsTwofaTotpGeneratingBtn : enabled ? s.settingsTwofaTotpSwitchBtn : s.settingsTwofaTotpSetupBtn}
      </button>
      {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}
    </div>
  );
}
