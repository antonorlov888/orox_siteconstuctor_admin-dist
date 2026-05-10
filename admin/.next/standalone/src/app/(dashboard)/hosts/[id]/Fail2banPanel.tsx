'use client';

import { useEffect, useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * v0.0.85 — fail2ban surface. Lives on the per-host page; reads
 * `/api/hosts/<id>/fail2ban` to list active bans, and POSTs / DELETEs
 * for ad-hoc add / unban.
 */

interface Row { ip: string; jail: string }

export default function Fail2banPanel({ hostId, strings }: { hostId: string; strings: Strings }) {
  const s = strings;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draftIp, setDraftIp] = useState('');
  const [draftJail, setDraftJail] = useState('sshd');

  async function refresh() {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/hosts/${encodeURIComponent(hostId)}/fail2ban`, { credentials: 'same-origin' });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        setErr(b.error || `${s.fail2banFailedPrefix} (${r.status})`);
        setRows([]);
        return;
      }
      const b = await r.json();
      setRows(b.banned || []);
    } catch (e) {
      setErr(String((e as Error).message || e));
      setRows([]);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void refresh(); }, [hostId]);

  async function unban(row: Row) {
    setBusy(true);
    try {
      const r = await fetch(`/api/hosts/${encodeURIComponent(hostId)}/fail2ban`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(row),
        credentials: 'same-origin',
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        alert(`${s.fail2banUnbanError}: ${b.error || r.status}`);
        return;
      }
      await refresh();
    } finally { setBusy(false); }
  }

  async function ban() {
    const ip = draftIp.trim();
    if (!ip) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/hosts/${encodeURIComponent(hostId)}/fail2ban`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ip, jail: draftJail }),
        credentials: 'same-origin',
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        alert(`${s.fail2banBanError}: ${b.error || r.status}`);
        return;
      }
      setDraftIp('');
      await refresh();
    } finally { setBusy(false); }
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div className="row" style={{ alignItems: 'center', gap: 8 }}>
        <h3 style={{ margin: 0 }}>{s.fail2banHeading}</h3>
        <span className="dim small">{rows ? `${rows.length} ${s.fail2banBannedSuffix}` : '…'}</span>
        <span className="spacer" />
        <button type="button" className="btn small secondary" onClick={refresh} disabled={busy}>
          {s.fail2banRefresh}
        </button>
      </div>
      {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}

      {rows && rows.length > 0 && (
        <table style={{ width: '100%', marginTop: 10, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.fail2banColIp}</th>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.fail2banColJail}</th>
              <th style={{ textAlign: 'right', padding: '4px 6px' }}>{s.fail2banColAction}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.jail}-${row.ip}`} style={{ borderBottom: '1px solid var(--border)' }}>
                <td className="mono small" style={{ padding: '6px' }}>{row.ip}</td>
                <td className="small" style={{ padding: '6px' }}>{row.jail}</td>
                <td style={{ padding: '6px', textAlign: 'right' }}>
                  <button type="button" className="btn small" onClick={() => unban(row)} disabled={busy}>
                    {s.fail2banUnban}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows && rows.length === 0 && <p className="dim small" style={{ marginTop: 8 }}>{s.fail2banNoActiveBans}</p>}

      <div className="row" style={{ marginTop: 12, gap: 6 }}>
        <input
          className="input mono"
          style={{ flex: 1, maxWidth: 220 }}
          value={draftIp}
          onChange={(e) => setDraftIp(e.target.value)}
          placeholder="91.234.56.78"
        />
        <select
          className="input"
          value={draftJail}
          onChange={(e) => setDraftJail(e.target.value)}
        >
          <option value="sshd">sshd</option>
          <option value="nginx-http-auth">nginx-http-auth</option>
          <option value="recidive">recidive</option>
        </select>
        <button type="button" className="btn small danger" onClick={ban} disabled={busy || !draftIp.trim()}>
          {s.fail2banBan}
        </button>
      </div>
    </section>
  );
}
