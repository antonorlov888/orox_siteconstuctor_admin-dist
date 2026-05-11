'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

export default function RotateLicenseForm({ strings }: { strings: Strings }) {
  const s = strings;
  const router = useRouter();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<{
    license_id: string;
    customer_name: string;
    expires_at: string;
    max_hosts: number;
    max_admin_users: number;
  } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setOk(null);
    const cleaned = key.replace(/\s+/g, '');
    if (cleaned.length < 40) {
      setErr(s.licenseRotateErrShort);
      return;
    }
    if (!confirm(s.licenseRotateConfirm)) return;
    setBusy(true);
    try {
      const r = await fetch('/api/system/license/rotate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ license_key: cleaned }),
      });
      const j = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        detail?: string;
        license_id?: string;
        customer_name?: string;
        max_hosts?: number;
        max_admin_users?: number;
        expires_at?: string;
      };
      if (!r.ok || !j.ok) {
        setErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setOk({
        license_id: j.license_id!,
        customer_name: j.customer_name!,
        expires_at: j.expires_at!,
        max_hosts: j.max_hosts!,
        max_admin_users: j.max_admin_users!,
      });
      setKey('');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 8 }}>
      <label>
        <span>{s.licenseRotateFieldLabel}</span>
        <textarea
          className="input"
          rows={6}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          required
          disabled={busy}
          placeholder="eyJhbGciOiJFZERTQSI..."
          spellCheck={false}
          autoComplete="off"
          style={{ fontFamily: 'monospace', fontSize: '0.85rem', wordBreak: 'break-all' }}
        />
        <p className="dim small" style={{ marginTop: 4 }}>{s.licenseRotateFieldHelp}</p>
      </label>
      {err && (
        <div className="card" style={{ marginTop: 8, borderColor: 'var(--danger, #d33)' }}>
          <p className="error small" style={{ margin: 0 }}>{err}</p>
        </div>
      )}
      {ok && (
        <div className="card" style={{ marginTop: 8, borderColor: 'var(--ok, #070)' }}>
          <p style={{ color: 'var(--ok, #070)', margin: 0 }}>
            {s.licenseRotateOkTpl
              .replace('{license}', ok.license_id)
              .replace('{customer}', ok.customer_name)
              .replace('{hosts}', String(ok.max_hosts))
              .replace('{users}', String(ok.max_admin_users))
              .replace('{expires}', new Date(ok.expires_at).toLocaleDateString())}
          </p>
        </div>
      )}
      <button className="btn" type="submit" disabled={busy || key.length < 40} style={{ marginTop: 8 }}>
        {busy ? s.licenseRotatingBtn : s.licenseRotateBtn}
      </button>
    </form>
  );
}
