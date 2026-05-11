'use client';

import { useEffect, useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * v0.0.127 — Host visitor analytics panel.
 *
 * Aggregates the host's combo-analytics jsonl + audit log into a single
 * snapshot of who is hitting the public site(s) on this host:
 *
 *   - Totals (24h + 7d visits / unique visitors)
 *   - Per-site rollup (top sites by 24h visits)
 *   - Top paths viewed in the last 24h
 *   - Top documents viewed in the last 24h (sessions + stream count)
 *   - Recent activity table (last 50 visits, masked visitor id)
 *
 * Backend at host-api `/host-visitors-summary`, surfaced via admin
 * `/api/hosts/<id>/visitors`.
 *
 * TODO i18n v0.0.128 — extract strings to ui-locale once the bulk
 * RU sweep merges. Rendered inline EN for now to avoid merge churn.
 */

interface Summary {
  generated_at: string;
  totals: { visits_24h: number; uniques_24h: number; visits_7d: number; uniques_7d: number };
  per_site: Array<{ slug: string; visits_24h: number; uniques_24h: number; visits_7d: number }>;
  top_paths_24h: Array<{ path: string; slug: string; visits: number }>;
  top_documents_24h: Array<{ slug: string; document_id: string; sessions: number; streams: number }>;
  recent_visits: Array<{ ts: string; slug: string; path: string; visitor_short: string; referer: string | null }>;
}

export default function HostVisitorsPanel({ hostId, strings }: { hostId: string; strings: Strings }) {
  const s = strings;
  const [data, setData] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/hosts/${encodeURIComponent(hostId)}/visitors`, {
        credentials: 'same-origin',
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        setErr(b.error || `HTTP ${r.status}`);
        setData(null);
        return;
      }
      setData((await r.json()) as Summary);
    } catch (e) {
      setErr(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void refresh(); }, [hostId]);

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div className="row" style={{ alignItems: 'center', gap: 8 }}>
        <h3 style={{ margin: 0 }}>{s.hostVisitorsHeading}</h3>
        {data && (
          <span className="dim small">
            {s.hostVisitorsGeneratedAtTpl.replace(
              '{time}',
              new Date(data.generated_at).toLocaleTimeString(),
            )}
          </span>
        )}
        <span className="spacer" />
        <button type="button" className="btn small secondary" onClick={refresh} disabled={busy}>
          {s.hostVisitorsRefresh}
        </button>
      </div>
      {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}

      {!data && !err && <p className="dim small">{s.hostVisitorsLoading}</p>}

      {data && (
        <>
          <div className="row" style={{ marginTop: 12, gap: 24, flexWrap: 'wrap' }}>
            <Stat label={s.hostVisitorsStatVisits24h} value={data.totals.visits_24h} />
            <Stat label={s.hostVisitorsStatUniques24h} value={data.totals.uniques_24h} />
            <Stat label={s.hostVisitorsStatVisits7d} value={data.totals.visits_7d} />
            <Stat label={s.hostVisitorsStatUniques7d} value={data.totals.uniques_7d} />
          </div>

          {data.per_site.length > 0 && (
            <Section title={s.hostVisitorsSitesHeading}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsSitesColSlug}</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }}>{s.hostVisitorsSitesColVisits24h}</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }}>{s.hostVisitorsSitesColUniques24h}</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }}>{s.hostVisitorsSitesColVisits7d}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.per_site.map((r) => (
                    <tr key={r.slug} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td className="mono small" style={{ padding: '6px' }}>{r.slug}</td>
                      <td className="mono small" style={{ padding: '6px', textAlign: 'right' }}>{r.visits_24h}</td>
                      <td className="mono small" style={{ padding: '6px', textAlign: 'right' }}>{r.uniques_24h}</td>
                      <td className="mono small" style={{ padding: '6px', textAlign: 'right' }}>{r.visits_7d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          {data.top_paths_24h.length > 0 && (
            <Section title={s.hostVisitorsTopPathsHeading}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsTopPathsColSlug}</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsTopPathsColPath}</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }}>{s.hostVisitorsTopPathsColVisits}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.top_paths_24h.map((r, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td className="mono small" style={{ padding: '6px' }}>{r.slug}</td>
                      <td className="mono small" style={{ padding: '6px' }}>{r.path}</td>
                      <td className="mono small" style={{ padding: '6px', textAlign: 'right' }}>{r.visits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          {data.top_documents_24h.length > 0 && (
            <Section title={s.hostVisitorsTopDocsHeading}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsTopDocsColSlug}</th>
                    <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsTopDocsColDoc}</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }} title={s.hostVisitorsTopDocsColSessionsTitle}>{s.hostVisitorsTopDocsColSessions}</th>
                    <th style={{ textAlign: 'right', padding: '4px 6px' }} title={s.hostVisitorsTopDocsColStreamsTitle}>{s.hostVisitorsTopDocsColStreams}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.top_documents_24h.map((r, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td className="mono small" style={{ padding: '6px' }}>{r.slug}</td>
                      <td className="mono small" style={{ padding: '6px' }}>{r.document_id}</td>
                      <td className="mono small" style={{ padding: '6px', textAlign: 'right' }}>{r.sessions}</td>
                      <td className="mono small" style={{ padding: '6px', textAlign: 'right' }}>{r.streams}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          {data.recent_visits.length > 0 && (
            <Section title={s.hostVisitorsRecentHeading}>
              <p className="dim small" style={{ margin: '0 0 8px' }}>
                {s.hostVisitorsRecentIntro}
              </p>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsRecentColWhen}</th>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsRecentColSlug}</th>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsRecentColPath}</th>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsRecentColVisitor}</th>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>{s.hostVisitorsRecentColReferer}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent_visits.map((v, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td className="mono small" style={{ padding: '6px' }}>{v.ts}</td>
                        <td className="mono small" style={{ padding: '6px' }}>{v.slug}</td>
                        <td className="mono small" style={{ padding: '6px' }}>{v.path}</td>
                        <td className="mono small" style={{ padding: '6px' }}>{v.visitor_short}</td>
                        <td className="mono small" style={{ padding: '6px', maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={v.referer ?? ''}>
                          {v.referer ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          {data.totals.visits_24h === 0 && data.totals.visits_7d === 0 && (
            <p className="dim small" style={{ marginTop: 12 }}>
              {s.hostVisitorsEmpty}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="dim small">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 600, fontFamily: 'monospace' }}>
        {value.toLocaleString()}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginTop: 18, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
      <h4 style={{ margin: '0 0 8px' }}>{title}</h4>
      {children}
    </div>
  );
}
