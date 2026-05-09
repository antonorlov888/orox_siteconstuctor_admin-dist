'use client';

import { useEffect, useState } from 'react';

/**
 * v0.0.80 — investor list management. List, add, remove. "Mint link"
 * generates a one-time access path the GP forwards manually until SMTP
 * is wired in a future release.
 */
export default function InvestorsPanel({ hostId, slug, publicUrl }: { hostId: string; slug: string; publicUrl?: string }) {
  const [emails, setEmails] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [linkPreview, setLinkPreview] = useState<{ email: string; url: string; expires_in: number } | null>(null);

  async function refresh() {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/investors`, { credentials: 'same-origin' });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        setErr(b.error || `Failed (${r.status})`);
        setEmails([]);
        return;
      }
      const b = await r.json();
      setEmails(b.emails || []);
    } catch (e) {
      setErr(String((e as Error).message || e));
      setEmails([]);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void refresh(); }, [hostId, slug]);

  async function add() {
    const email = draft.trim();
    if (!email) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/investors`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
        credentials: 'same-origin',
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        alert(`Could not add: ${b.error || r.status}`);
        return;
      }
      setDraft('');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove(email: string) {
    if (!confirm(`Remove ${email} from the investor list? Any active session for this email will be revoked.`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/investors`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
        credentials: 'same-origin',
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        alert(`Could not remove: ${b.error || r.status}`);
        return;
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function previewLink(email: string) {
    setBusy(true);
    try {
      const r = await fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/investors`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
        credentials: 'same-origin',
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        alert(`Could not mint: ${b.error || r.status}`);
        return;
      }
      const b = await r.json();
      const baseUrl = publicUrl?.replace(/\/+$/, '') || '';
      setLinkPreview({ email, url: baseUrl + b.path, expires_in: b.expires_in });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="row" style={{ alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Investor list</h3>
        <span className="dim small">{emails ? `${emails.length} on list` : '…'}</span>
      </div>

      <p className="dim small">
        Per-block <strong>Visibility = gated</strong> requires a session
        cookie minted from a magic link. Add an email here, click
        &ldquo;Mint link&rdquo;, paste the URL into your email client.
        Live access is revoked the moment you remove the email.
      </p>

      <div className="row" style={{ gap: 6, marginTop: 12 }}>
        <input
          className="input"
          style={{ flex: 1, maxWidth: 320 }}
          type="email"
          placeholder="lp@fund.example"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add(); } }}
        />
        <button type="button" className="btn small" onClick={add} disabled={busy || !draft.trim()}>+ Add</button>
        <button type="button" className="btn small secondary" onClick={refresh} disabled={busy}>Refresh</button>
      </div>
      {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}

      {emails && emails.length === 0 && (
        <p className="dim" style={{ marginTop: 12 }}>No investors yet. Gated blocks render the NDA / login form to every visitor.</p>
      )}

      {emails && emails.length > 0 && (
        <table style={{ width: '100%', marginTop: 12, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>Email</th>
              <th style={{ textAlign: 'right', padding: '4px 6px' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {emails.map((email) => (
              <tr key={email} style={{ borderBottom: '1px solid var(--border)' }}>
                <td className="mono small" style={{ padding: '6px' }}>{email}</td>
                <td style={{ padding: '6px', textAlign: 'right' }}>
                  <button type="button" className="btn small" onClick={() => previewLink(email)} disabled={busy} style={{ marginRight: 6 }}>
                    Mint link
                  </button>
                  <button type="button" className="btn small danger" onClick={() => remove(email)} disabled={busy}>
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {linkPreview && (
        <div className="card" style={{ marginTop: 16 }}>
          <h4 style={{ margin: 0, marginBottom: 6 }}>Magic link for {linkPreview.email}</h4>
          <p className="dim small">
            Expires in {Math.floor(linkPreview.expires_in / 60)} minutes. Forward this URL to the investor.
          </p>
          <input
            className="input mono small"
            readOnly
            value={linkPreview.url}
            style={{ width: '100%', marginTop: 6 }}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            type="button"
            className="btn small"
            style={{ marginTop: 6 }}
            onClick={() => { void navigator.clipboard.writeText(linkPreview.url); }}
          >
            Copy
          </button>
          <button
            type="button"
            className="btn small secondary"
            style={{ marginTop: 6, marginLeft: 6 }}
            onClick={() => setLinkPreview(null)}
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
