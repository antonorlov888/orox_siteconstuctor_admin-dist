'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

/**
 * v0.0.76 — Phase 1.4 per-site snapshot panel for the site editor.
 *
 * Shows the list of /var/sites/_backups/<slug>/<ts>.tar.gz on the host,
 * with buttons to take a new snapshot or restore an existing one.
 * Restore prompts a typed-confirmation just like DeleteSiteButton.
 *
 * v0.0.130 — fully localised.
 */

interface Snapshot {
  ts: string;
  size: number;
  created_at: string;
  path: string;
}

type Strings = UIStrings['pages'];

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fmtTs(ts: string): string {
  // ts: YYYYMMDDTHHMMSSZ — show as "2026-05-07 12:34:56 UTC".
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(ts);
  if (!m) return ts;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]} UTC`;
}

export default function SnapshotsPanel({ hostId, slug, strings }: { hostId: string; slug: string; strings: Strings }) {
  const t = strings;
  const router = useRouter();
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null);
  const [retention, setRetention] = useState<number>(10);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmTs, setConfirmTs] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [render, setRender] = useState<{ ok: boolean; stderr?: string } | null>(null);

  async function refresh() {
    setErr(null);
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/snapshots`,
      );
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setSnaps(j.snapshots);
      setRetention(j.retention ?? 10);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  useEffect(() => {
    void refresh();
  }, [hostId, slug]);

  async function take() {
    setBusy(true); setErr(null); setRender(null);
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/snapshots`,
        { method: 'POST' },
      );
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function doRestore() {
    if (!confirmTs || typed !== slug) return;
    setBusy(true); setErr(null); setRender(null);
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/snapshots/${encodeURIComponent(confirmTs)}/restore`,
        { method: 'POST' },
      );
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setConfirmTs(null);
      setTyped('');
      setRender(j.render);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="row">
        <strong>{t.snapshotsTitle}</strong>
        <span className="dim small">{t.snapshotsRetentionTpl.replace('{n}', String(retention))}</span>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={() => void take()} disabled={busy}>
          {busy && !confirmTs ? t.snapshotsTaking : t.snapshotsTakeNow}
        </button>
      </div>
      <p className="small dim" style={{ marginTop: 4 }}>
        {t.snapshotsDescTpl.replace('{slug}', slug)}
      </p>

      {err && <p className="error small">{err}</p>}
      {render && !render.ok && (
        <p className="error small">
          {t.snapshotsRestoreFailedTpl.replace(
            '{stderr}',
            render.stderr?.slice(0, 300) ?? '(no stderr)',
          )}
        </p>
      )}

      {snaps == null ? (
        <p className="dim small">{t.snapshotsLoading}</p>
      ) : snaps.length === 0 ? (
        <p className="dim small">{t.snapshotsEmpty}</p>
      ) : (
        <table className="data" style={{ width: '100%', marginTop: 8 }}>
          <thead>
            <tr>
              <th>{t.snapshotsColWhen}</th>
              <th>{t.snapshotsColSize}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {snaps.map((s) => (
              <tr key={s.ts}>
                <td className="small">{fmtTs(s.ts)}</td>
                <td className="small">{fmtSize(s.size)}</td>
                <td>
                  <button
                    type="button"
                    className="btn small secondary"
                    onClick={() => { setConfirmTs(s.ts); setTyped(''); setErr(null); }}
                    disabled={busy}
                  >
                    {t.snapshotsRestore}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {confirmTs && (
        <div
          className="card"
          style={{ marginTop: 8, borderLeft: '4px solid var(--warn)' }}
        >
          <p className="small">
            {t.snapshotsRestoreConfirmTpl
              .replace('{ts}', fmtTs(confirmTs))
              .split('{slug}').join(slug)}
          </p>
          <label>
            <span>{t.snapshotsTypeSlugToConfirmTpl.replace('{slug}', slug)}</span>
            <input
              className="input" value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={slug} autoComplete="off" spellCheck={false}
              disabled={busy}
            />
          </label>
          <div className="row" style={{ marginTop: 8 }}>
            <span className="spacer" />
            <button
              type="button" className="btn small secondary"
              onClick={() => { setConfirmTs(null); setTyped(''); }}
              disabled={busy}
            >
              {t.snapshotsCancel}
            </button>
            <button
              type="button" className="btn small danger"
              onClick={() => void doRestore()}
              disabled={busy || typed !== slug}
            >
              {busy ? t.snapshotsRestoring : t.snapshotsRestoreBtn}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
