'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Stage 3a — "Delete site" danger-zone card for the site editor.
 *
 * Guardrails:
 *   - Collapsed by default behind an "Advanced: danger zone" disclosure, so
 *     we never show a big red "Delete" on the first page render.
 *   - Operator must type the slug verbatim before the destructive button
 *     enables. Matches the GitHub / Stripe repo-delete pattern.
 *   - Server side: DELETE /api/sites/:host_id/:slug removes the files on the
 *     host, drops Domain rows, writes audit action='site.deleted'. This
 *     component is UI only — no secrets involved.
 */
export default function DeleteSiteButton({
  hostId,
  slug,
}: {
  hostId: string;
  slug: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [purge, setPurge] = useState(false); // v0.0.74 — default OFF (safe).
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function doDelete() {
    if (typed !== slug) return;
    setErr(null);
    setBusy(true);
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}`,
        {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ purge }),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      // Navigate back to the site list on success. router.refresh() reloads
      // server data so the list reflects the deletion.
      router.replace('/sites');
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div
        className="card"
        style={{ borderLeft: '4px solid var(--warn)', background: 'transparent' }}
      >
        <div className="row">
          <strong className="dim small">Danger zone</strong>
          <span className="spacer" />
          <button
            type="button"
            className="btn small secondary"
            onClick={() => setOpen(true)}
          >
            Show delete-site option
          </button>
        </div>
      </div>
    );
  }

  const canDelete = typed === slug && !busy;

  return (
    <div
      className="card"
      style={{ borderLeft: '4px solid var(--danger)', background: 'rgba(255, 89, 89, 0.06)' }}
    >
      <div className="row">
        <strong style={{ color: 'var(--danger)' }}>Delete site</strong>
        <span className="spacer" />
        <button
          type="button"
          className="btn small secondary"
          onClick={() => {
            setOpen(false);
            setTyped('');
            setErr(null);
          }}
          disabled={busy}
        >
          Cancel
        </button>
      </div>
      <p className="small dim" style={{ marginTop: 8 }}>
        This removes the site&apos;s admin record and detaches its domain.
        On-disk content on the host VM (config, assets, uploaded PDFs,
        rendered HTML) is kept by default — tick the checkbox below to also
        purge it. Either way, this cannot be undone from the UI.
      </p>
      <label>
        <span>Type the slug &quot;{slug}&quot; to confirm</span>
        <input
          className="input"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={slug}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
        />
      </label>
      <label className="row" style={{ marginTop: 8, gap: 8 }}>
        <input
          type="checkbox"
          checked={purge}
          onChange={(e) => setPurge(e.target.checked)}
          disabled={busy}
        />
        <span className="small">
          Also purge from host VM (deletes <code>/var/sites/{slug}/</code>,
          rendered HTML, and the per-site nginx file). Reports bytes freed in
          the audit log.
        </span>
      </label>
      {err && <p className="error small">{err}</p>}
      <div className="row" style={{ marginTop: 8 }}>
        <span className="spacer" />
        <button
          type="button"
          className="btn danger"
          onClick={() => void doDelete()}
          disabled={!canDelete}
        >
          {busy ? 'Deleting…' : `Delete ${slug}`}
        </button>
      </div>
    </div>
  );
}
