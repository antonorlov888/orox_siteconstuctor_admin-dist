'use client';

import { useEffect, useState } from 'react';

/**
 * v0.0.79 — Q&A admin inbox. Lists every thread (incl. hidden) and lets
 * the GP answer or hide. Status changes + answers are appended to the
 * host-side jsonl through `/api/sites/<host>/<slug>/qa`.
 */

interface Question {
  id: string;
  ts: string;
  asker_email: string;
  body: string;
  asker_ip_masked?: string;
}
interface Answer { id: string; ts: string; body: string; author_email?: string }
interface Thread {
  question: Question;
  answers: Answer[];
  status: 'open' | 'answered' | 'hidden' | 'closed';
}

function fmtDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return iso;
  return d.toISOString().slice(0, 16).replace('T', ' ') + 'Z';
}

export default function InboxPanel({ hostId, slug }: { hostId: string; slug: string }) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/qa`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 404) {
          setThreads([]);
          setErr('No Q&A block on this site yet — add one to the Content tab.');
          return;
        }
        setErr(body.error || `Failed (${res.status})`);
        setThreads([]);
        return;
      }
      const body = await res.json();
      setThreads(body.threads || []);
    } catch (e) {
      setErr(String((e as Error).message || e));
      setThreads([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, [hostId, slug]);

  async function postAnswer(qid: string) {
    const draft = (drafts[qid] || '').trim();
    if (!draft) return;
    setBusy(qid);
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/qa`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId: qid, body: draft }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(`Could not post: ${body.error || res.status}`);
        return;
      }
      setDrafts((d) => ({ ...d, [qid]: '' }));
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(qid: string, status: 'open' | 'hidden' | 'closed') {
    setBusy(qid);
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/qa`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionId: qid, status }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(`Could not change status: ${body.error || res.status}`);
        return;
      }
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  if (loading && !threads) return <div className="card"><p className="dim">Loading inbox…</p></div>;
  if (err && (!threads || threads.length === 0)) {
    return (
      <div className="card">
        <p className="dim small">{err}</p>
        <button type="button" className="btn small" onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    );
  }
  if (!threads || threads.length === 0) {
    return (
      <div className="card">
        <p className="dim">No questions yet.</p>
        <button type="button" className="btn small" onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="row" style={{ marginBottom: 8, alignItems: 'center', gap: 8 }}>
        <h3 style={{ margin: 0 }}>Q&amp;A inbox</h3>
        <span className="dim small">
          {threads.length} thread{threads.length === 1 ? '' : 's'} ·
          {' '}{threads.filter((t) => t.status === 'open').length} open
        </span>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={refresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {threads.map((t) => {
        const qid = t.question.id;
        const isHidden = t.status === 'hidden';
        return (
          <div className="card" key={qid} style={{ marginBottom: 10, opacity: isHidden ? 0.55 : 1 }}>
            <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
              <strong>{t.question.asker_email}</strong>
              <span className="dim small">{fmtDate(t.question.ts)}</span>
              {t.question.asker_ip_masked && <span className="mono small dim">IP {t.question.asker_ip_masked}</span>}
              <span className="spacer" />
              <span className="small" style={{
                padding: '2px 8px',
                borderRadius: 10,
                background: t.status === 'open' ? '#fef3c7' : t.status === 'answered' ? '#d1fae5' : '#e5e7eb',
                color: '#1f2937',
              }}>
                {t.status}
              </span>
            </div>
            <p style={{ margin: '6px 0', whiteSpace: 'pre-wrap' }}>{t.question.body}</p>

            {t.answers.length > 0 && (
              <div style={{ marginLeft: 12, borderLeft: '2px solid var(--border)', paddingLeft: 10, marginTop: 6 }}>
                {t.answers.map((a) => (
                  <div key={a.id} style={{ marginBottom: 6 }}>
                    <div className="dim small">
                      {a.author_email || 'GP'} · {fmtDate(a.ts)}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{a.body}</div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ marginTop: 8 }}>
              <textarea
                className="input"
                rows={2}
                placeholder="Write a public reply (visible to all viewers of the site)"
                value={drafts[qid] ?? ''}
                onChange={(e) => setDrafts((d) => ({ ...d, [qid]: e.target.value }))}
                disabled={busy === qid}
              />
              <div className="row" style={{ marginTop: 6, gap: 6 }}>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => postAnswer(qid)}
                  disabled={busy === qid || !(drafts[qid] || '').trim()}
                >
                  Post answer
                </button>
                {!isHidden ? (
                  <button
                    type="button"
                    className="btn small secondary"
                    onClick={() => setStatus(qid, 'hidden')}
                    disabled={busy === qid}
                  >
                    Hide thread
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn small secondary"
                    onClick={() => setStatus(qid, 'open')}
                    disabled={busy === qid}
                  >
                    Unhide
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
