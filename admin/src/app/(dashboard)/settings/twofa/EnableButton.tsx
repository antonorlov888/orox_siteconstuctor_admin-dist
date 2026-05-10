'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * Stage 2 (v0.2.3) — 2FA enroll / disable control.
 *
 * Three-phase UX:
 *   idle -> clicking "Enable" POSTs action='enroll'; we surface the test-code
 *           input. The user types the code from their email.
 *   confirming -> "Confirm" POSTs action='confirm'; on success we router.refresh().
 *   enabled -> shows "Disable" — POSTs action='disable'.
 */
export default function EnableButton({
  enabled,
  smtpConfigured,
  strings,
}: {
  enabled: boolean;
  smtpConfigured: boolean;
  strings: Strings;
}) {
  const s = strings;
  const router = useRouter();
  const [phase, setPhase] = useState<'idle' | 'confirming'>('idle');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function enroll() {
    setErr(null);
    setNote(null);
    setBusy(true);
    try {
      const r = await fetch('/api/settings/twofa', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'enroll' }),
      });
      const j = (await r.json()) as { error?: string; smtp_delivered?: boolean; detail?: string };
      if (!r.ok) {
        setErr(j.detail ?? j.error ?? s.settingsTwofaCouldNotStart);
        return;
      }
      setPhase('confirming');
      if (!j.smtp_delivered) {
        setNote(s.settingsTwofaSmtpEnrollNotSent);
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/settings/twofa', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'confirm', code }),
      });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) {
        setErr(j.error ?? s.settingsTwofaCouldNotConfirm);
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
      const r = await fetch('/api/settings/twofa', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'disable' }),
      });
      if (!r.ok) {
        setErr(s.settingsTwofaCouldNotDisable);
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (enabled) {
    return (
      <div>
        <p className="small">
          <span style={{ color: '#16a34a', fontWeight: 600 }}>{s.settingsTwofaEnabledLabel}</span> — {s.settingsTwofaEnabledEmailDesc}
        </p>
        <button className="btn secondary" onClick={disable} disabled={busy}>
          {busy ? s.settingsTwofaDisablingBtn : s.settingsTwofaDisableBtn}
        </button>
        {err && <p className="error small">{err}</p>}
      </div>
    );
  }

  if (phase === 'confirming') {
    return (
      <div>
        <p className="small dim">
          {s.settingsTwofaConfirmingPrompt}
        </p>
        {note && <p className="small" style={{ color: '#a16207' }}>{note}</p>}
        <input
          className="input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="123456"
        />
        {err && <p className="error small">{err}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="btn" onClick={confirm} disabled={busy || code.length !== 6}>
            {busy ? s.settingsTwofaConfirmingBtn : s.settingsTwofaCodeConfirm}
          </button>
          <button className="btn secondary" onClick={enroll} disabled={busy}>
            {s.settingsTwofaResendBtn}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {!smtpConfigured && (
        <p className="small" style={{ color: '#a16207' }}>
          {s.settingsTwofaSmtpEnrollHint}
        </p>
      )}
      <button className="btn" onClick={enroll} disabled={busy}>
        {busy ? s.settingsTwofaStartingBtn : s.settingsTwofaEnableBtn}
      </button>
      {err && <p className="error small">{err}</p>}
    </div>
  );
}
