'use client';

import { useState } from 'react';

interface Props {
  adminEmail: string | null;
  currentFqdn: string | null;
}

export default function AttachAdminDomainForm({ adminEmail, currentFqdn }: Props) {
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
      // Most likely the ff-admin process restarted before the response
      // landed — that's actually success on the wrapper side.
      setErr(
        `Lost connection — admin probably restarted. Try logging in at https://${fqdn.trim().toLowerCase()}/ now.`
      );
    } finally {
      setBusy(false);
    }
  }

  if (blocked) {
    return (
      <p className="error small" style={{ marginTop: 12 }}>
        ADMIN_EMAIL is missing in <code>/opt/ff-admin/admin/.env</code>.
        Let&apos;s Encrypt requires a real registration email — set it
        and restart <code>ff-admin</code>, then refresh this page.
      </p>
    );
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 12 }}>
      <label>
        <span>Admin FQDN</span>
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
              Attaching…
            </span>
          ) : currentFqdn ? (
            'Change to this domain'
          ) : (
            'Attach domain'
          )}
        </button>
        {busy && (
          <p
            className="small"
            role="status"
            aria-live="polite"
            style={{ margin: 0, color: 'var(--warn)' }}
          >
            ⏳ This usually takes ~30 seconds. Do not close this tab — admin will
            restart at the new domain when it&apos;s done.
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
            Domain attached. Admin restarted — your current session is now
            invalid. Log in at:{' '}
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
