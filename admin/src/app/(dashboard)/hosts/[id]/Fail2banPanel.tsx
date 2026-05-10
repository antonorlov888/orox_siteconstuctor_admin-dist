'use client';

import { useEffect, useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * v0.0.117 — three-named-jail rewrite. The panel now renders one
 * card per jail (sshd / ff-host-docs / ff-host-public) with a
 * plain-language label and a one-line description so the operator
 * understands which abuse signal each jail blocks. Each card has
 * its own ban-by-IP form scoped to that jail; pre-fix the operator
 * had a single dropdown listing 'sshd' / 'nginx-http-auth' /
 * 'recidive' — but only sshd actually existed on the host, so
 * banning into 'nginx-http-auth' or 'recidive' silently failed at
 * the host-api layer (the jails are not configured in fail2ban).
 */

interface Row { ip: string; jail: string }
type JailKey = 'sshd' | 'ff-host-docs' | 'ff-host-public';

interface JailCard {
  key: JailKey;
  label: string;
  desc: string;
}

export default function Fail2banPanel({ hostId, strings }: { hostId: string; strings: Strings }) {
  const s = strings;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cards: JailCard[] = [
    { key: 'sshd',            label: s.fail2banJailSshLabel,  desc: s.fail2banJailSshDesc },
    { key: 'ff-host-docs',    label: s.fail2banJailDocsLabel, desc: s.fail2banJailDocsDesc },
    { key: 'ff-host-public',  label: s.fail2banJailSiteLabel, desc: s.fail2banJailSiteDesc },
  ];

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

      {cards.map((c) => (
        <JailSection
          key={c.key}
          card={c}
          rows={(rows ?? []).filter((r) => r.jail === c.key)}
          busy={busy}
          strings={s}
          onUnban={unban}
          onBan={async (ip) => {
            setBusy(true);
            try {
              const r = await fetch(`/api/hosts/${encodeURIComponent(hostId)}/fail2ban`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ ip, jail: c.key }),
                credentials: 'same-origin',
              });
              if (!r.ok) {
                const b = await r.json().catch(() => ({}));
                alert(`${s.fail2banBanError}: ${b.error || r.status}`);
                return false;
              }
              await refresh();
              return true;
            } finally { setBusy(false); }
          }}
        />
      ))}
    </section>
  );
}

function JailSection({
  card, rows, busy, strings, onUnban, onBan,
}: {
  card: JailCard;
  rows: Row[];
  busy: boolean;
  strings: Strings;
  onUnban: (row: Row) => Promise<void>;
  onBan: (ip: string) => Promise<boolean>;
}) {
  const s = strings;
  const [draft, setDraft] = useState('');

  return (
    <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
      <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
        <strong>{card.label}</strong>
        <span className="dim small mono">{card.key}</span>
        <span className="spacer" />
        <span className="small dim">{rows.length} {s.fail2banBannedSuffix}</span>
      </div>
      <p className="small dim" style={{ margin: '4px 0 8px' }}>{card.desc}</p>

      {rows.length > 0 ? (
        <table style={{ width: '100%', marginTop: 4, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.fail2banColIp}</th>
              <th style={{ textAlign: 'right', padding: '4px 6px' }}>{s.fail2banColAction}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.jail}-${row.ip}`} style={{ borderBottom: '1px solid var(--border)' }}>
                <td className="mono small" style={{ padding: '6px' }}>{row.ip}</td>
                <td style={{ padding: '6px', textAlign: 'right' }}>
                  <button type="button" className="btn small" onClick={() => onUnban(row)} disabled={busy}>
                    {s.fail2banUnban}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="dim small">{s.fail2banNoActiveBans}</p>
      )}

      <div className="row" style={{ marginTop: 10, gap: 6 }}>
        <input
          className="input mono"
          style={{ flex: 1, maxWidth: 260 }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={s.fail2banIpPlaceholder}
        />
        <button
          type="button"
          className="btn small danger"
          disabled={busy || !draft.trim()}
          onClick={async () => {
            const ok = await onBan(draft.trim());
            if (ok) setDraft('');
          }}
        >
          {s.fail2banAddBan}
        </button>
      </div>
    </div>
  );
}
