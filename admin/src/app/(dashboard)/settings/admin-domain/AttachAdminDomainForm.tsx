'use client';

import { useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

interface Props {
  adminEmail: string | null;
  currentFqdn: string | null;
  strings: Strings;
}

export default function AttachAdminDomainForm({ adminEmail, currentFqdn, strings }: Props) {
  const s = strings;
  const [fqdn, setFqdn] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okUrl, setOkUrl] = useState<string | null>(null);
  const [log, setLog] = useState<string>('');

  const blocked = !adminEmail;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setOkUrl(null);
    setLog('');
    setBusy(true);
    try {
      const res = await fetch('/api/settings/admin-domain', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fqdn: fqdn.trim().toLowerCase() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json.detail ?? json.error ?? `HTTP ${res.status}`);
        if (json.stdout) setLog(json.stdout);
        if (json.stderr) setLog((p) => `${p}\n${json.stderr}`.trim());
        return;
      }
      setOkUrl(json.new_url);
      if (json.stdout) setLog(json.stdout);
    } catch (e2) {
      // The ff-admin process restarted before the response landed (step 5
      // of the wrapper script). v0.0.106 — instead of showing red error,
      // probe the new domain to confirm it's live, then surface success.
      const target = `https://${fqdn.trim().toLowerCase()}`;
      let live = false;
      for (let i = 0; i < 8 && !live; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        try {
          // Any response (even 401 — healthz is gated to loopback) means
          // nginx + new cert + ff-admin are all up at the new origin.
          const probe = await fetch(`${target}/api/healthz`, {
            method: 'GET',
            cache: 'no-store',
            credentials: 'omit',
          });
          if (probe.status > 0) { live = true; break; }
        } catch { /* keep retrying */ }
      }
      if (live) {
        setOkUrl(target);
      } else {
        setErr(
          s.settingsAdminDomainConnLost.replace('{fqdn}', fqdn.trim().toLowerCase()),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  if (blocked) {
    return (
      <p className="error small" style={{ marginTop: 12 }}>
        {s.settingsAdminDomainBlockedAdminEmail}
      </p>
    );
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 12 }}>
      <label>
        <span>{s.settingsAdminDomainFqdnLabel}</span>
        <input
          className="input"
          required
          minLength={4}
          value={fqdn}
          onChange={(e) => setFqdn(e.target.value)}
          placeholder={currentFqdn ?? 'admin.your-firm.example'}
          autoComplete="off"
          spellCheck={false}
          pattern="^[a-z0-9.\-]+$"
          style={{ fontFamily: 'monospace' }}
        />
      </label>
      <div className="row" style={{ marginTop: 12 }}>
        <button
          className="btn"
          type="submit"
          aria-busy={busy}
          disabled={busy}
          style={
            busy
              ? { opacity: 0.55, cursor: 'progress', filter: 'grayscale(0.4)' }
              : undefined
          }
        >
          {busy ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span
                aria-hidden
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  border: '2px solid currentColor',
                  borderTopColor: 'transparent',
                  display: 'inline-block',
                  animation: 'ff-spin 0.9s linear infinite',
                }}
              />
              {s.settingsAdminDomainBtnAttaching}
            </span>
          ) : currentFqdn ? (
            s.settingsAdminDomainBtnChange
          ) : (
            s.settingsAdminDomainBtnAttach
          )}
        </button>
        {busy && (
          <p
            className="small"
            role="status"
            aria-live="polite"
            style={{ margin: 0, color: 'var(--warn)' }}
          >
            {s.settingsAdminDomainBusyHint}
          </p>
        )}
      </div>
      <style>{`@keyframes ff-spin { to { transform: rotate(360deg); } }`}</style>
      {err && (
        <div className="card" style={{ marginTop: 12, borderColor: 'var(--danger, #d33)' }}>
          <p className="error">{err}</p>
          {log && <pre className="small">{log}</pre>}
        </div>
      )}
      {okUrl && (
        <div className="card" style={{ marginTop: 12, borderColor: 'var(--ok, #070)' }}>
          <p style={{ color: 'var(--ok, #070)' }}>
            {s.settingsAdminDomainSuccess}{' '}
            <a href={okUrl} style={{ fontWeight: 600 }}>
              {okUrl}
            </a>
          </p>
          {log && <pre className="small dim">{log}</pre>}
        </div>
      )}
    </form>
  );
}
