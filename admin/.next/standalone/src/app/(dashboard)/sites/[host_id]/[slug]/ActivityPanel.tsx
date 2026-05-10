'use client';

import { useEffect, useState } from 'react';

/**
 * v0.0.78 — Activity tab content. Pulls aggregated PDF view stats from
 * `GET /api/sites/<host>/<slug>/activity` and renders one card per
 * document, drilling into per-viewer dwell breakdowns.
 *
 * UX:
 *   - Document list (sessions desc) → click to expand viewers.
 *   - Per-viewer row: email, sessions, total dwell, last seen, page graph.
 *   - "Export CSV" generates a flat file from the JSON in the browser
 *     (no second round-trip to the host).
 */

interface ViewerRow {
  viewer_email: string;
  sessions: number;
  total_dwell_ms: number;
  first_seen: string;
  last_seen: string;
  per_page_dwell_ms: Record<string, number>;
  last_ip_masked?: string;
  /** v0.0.97 B17 — operator surface uses the unmasked IP when available;
   *  falls back to the masked one for old log lines. */
  last_ip?: string;
}

interface DocRow {
  document_id: string;
  total_sessions: number;
  unique_viewers: number;
  viewers: ViewerRow[];
}

function fmtDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function fmtDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return iso;
  return d.toISOString().slice(0, 16).replace('T', ' ') + 'Z';
}

function exportCsv(docs: DocRow[]): void {
  const header = ['document_id', 'viewer_email', 'sessions', 'total_dwell_ms', 'first_seen', 'last_seen', 'last_ip', 'last_ip_masked'];
  const lines = [header.join(',')];
  for (const d of docs) {
    for (const v of d.viewers) {
      const row = [
        csv(d.document_id),
        csv(v.viewer_email),
        v.sessions,
        v.total_dwell_ms,
        csv(v.first_seen),
        csv(v.last_seen),
        csv(v.last_ip || ''),
        csv(v.last_ip_masked || ''),
      ];
      lines.push(row.join(','));
    }
  }
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csv(s: string | number): string {
  const str = String(s ?? '');
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

interface DashboardStats {
  unique_actors_today: number;
  unique_actors_7d: number;
  unique_actors_30d: number;
  top_routes: Array<{ route: string; count: number }>;
  status_buckets: { '2xx': number; '3xx': number; '4xx': number; '5xx': number };
  last_deploy_ts?: string;
  events_scanned: number;
}

export default function ActivityPanel({
  hostId,
  slug,
}: {
  hostId: string;
  slug: string;
}) {
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  async function refresh(): Promise<void> {
    setLoading(true);
    setErr(null);
    try {
      const [actRes, dashRes] = await Promise.all([
        fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/activity`, { credentials: 'same-origin' }),
        fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/dashboard`, { credentials: 'same-origin' }),
      ]);
      if (!actRes.ok) {
        const body = await actRes.json().catch(() => ({}));
        setErr(body.error || `Failed (${actRes.status})`);
        setDocs([]);
        return;
      }
      const body = await actRes.json();
      setDocs(body.documents || []);
      if (dashRes.ok) {
        const dashBody = await dashRes.json().catch(() => null);
        if (dashBody) setStats(dashBody);
      }
    } catch (e) {
      setErr(String((e as Error).message || e));
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, [hostId, slug]);

  function toggle(id: string): void {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  if (loading && !docs) {
    return <div className="card"><p className="dim">Loading activity…</p></div>;
  }
  if (err) {
    return (
      <div className="card">
        <p className="error">Could not load activity: {err}</p>
        <button type="button" className="btn small" onClick={refresh}>Retry</button>
      </div>
    );
  }
  if (!docs || docs.length === 0) {
    return (
      <div className="card">
        <p className="dim">
          No PDF activity yet. Events appear here once a viewer opens any
          document on this site.
        </p>
        <button type="button" className="btn small" onClick={refresh}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    );
  }

  return (
    <div>
      {stats && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="row" style={{ alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div className="dim small">Visitors today</div>
              <div style={{ fontSize: '1.4em', fontWeight: 700 }}>{stats.unique_actors_today}</div>
            </div>
            <div>
              <div className="dim small">7-day uniques</div>
              <div style={{ fontSize: '1.4em', fontWeight: 700 }}>{stats.unique_actors_7d}</div>
            </div>
            <div>
              <div className="dim small">30-day uniques</div>
              <div style={{ fontSize: '1.4em', fontWeight: 700 }}>{stats.unique_actors_30d}</div>
            </div>
            <div>
              <div className="dim small">2xx / 4xx / 5xx</div>
              <div className="mono small">
                <span style={{ color: '#059669' }}>{stats.status_buckets['2xx']}</span> /{' '}
                <span style={{ color: '#d97706' }}>{stats.status_buckets['4xx']}</span> /{' '}
                <span style={{ color: '#dc2626' }}>{stats.status_buckets['5xx']}</span>
              </div>
            </div>
            <div>
              <div className="dim small">Last deploy</div>
              <div className="small mono">{stats.last_deploy_ts ? fmtDate(stats.last_deploy_ts) : '—'}</div>
            </div>
          </div>
          {stats.top_routes.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="dim small" style={{ marginBottom: 4 }}>Top routes (30 days)</div>
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                {stats.top_routes.map((r) => (
                  <li key={r.route} className="small mono" style={{ marginBottom: 2 }}>
                    {r.route} <span className="dim">· {r.count}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      <div className="row" style={{ marginBottom: 8, alignItems: 'center', gap: 8 }}>
        <h3 style={{ margin: 0 }}>PDF activity</h3>
        <span className="dim small">
          {docs.length} document{docs.length === 1 ? '' : 's'} · {docs.reduce((acc, d) => acc + d.total_sessions, 0)} session{docs.reduce((acc, d) => acc + d.total_sessions, 0) === 1 ? '' : 's'}
        </span>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
        <button type="button" className="btn small" onClick={() => exportCsv(docs)}>
          Export CSV
        </button>
      </div>

      {docs.map((d) => {
        const isOpen = expanded.has(d.document_id);
        return (
          <div className="card" key={d.document_id} style={{ marginBottom: 8 }}>
            <button
              type="button"
              className="row"
              onClick={() => toggle(d.document_id)}
              style={{
                width: '100%',
                background: 'transparent',
                border: 0,
                cursor: 'pointer',
                textAlign: 'left',
                gap: 8,
                alignItems: 'center',
                padding: 0,
              }}
              aria-expanded={isOpen}
            >
              <span style={{ fontWeight: 600 }}>{d.document_id}</span>
              <span className="dim small">
                {d.unique_viewers} viewer{d.unique_viewers === 1 ? '' : 's'} · {d.total_sessions} session{d.total_sessions === 1 ? '' : 's'}
              </span>
              <span className="spacer" />
              <span className="dim small">{isOpen ? '▾' : '▸'}</span>
            </button>
            {isOpen && (
              <table style={{ width: '100%', marginTop: 8, borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>Viewer</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }}>Sessions</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }}>Total dwell</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>Last seen</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>Last IP</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>Top pages</th>
                  </tr>
                </thead>
                <tbody>
                  {d.viewers.map((v) => {
                    const pages = Object.entries(v.per_page_dwell_ms || {})
                      .map(([p, ms]) => ({ p: Number(p), ms }))
                      .sort((a, b) => b.ms - a.ms)
                      .slice(0, 3);
                    return (
                      <tr key={v.viewer_email} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '4px 6px' }}>{v.viewer_email}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right' }}>{v.sessions}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right' }}>{fmtDuration(v.total_dwell_ms)}</td>
                        <td style={{ padding: '4px 6px' }}>{fmtDate(v.last_seen)}</td>
                        <td style={{ padding: '4px 6px' }}>
                          <span className="mono small">{v.last_ip || v.last_ip_masked || '—'}</span>
                        </td>
                        <td style={{ padding: '4px 6px' }} className="small">
                          {pages.length === 0 ? '—' :
                            pages.map((x) => `p${x.p} (${fmtDuration(x.ms)})`).join(', ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}
