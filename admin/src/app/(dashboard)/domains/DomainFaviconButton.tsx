'use client';

import { useState } from 'react';

/**
 * v0.0.129 — per-domain favicon upload affordance on the /domains page.
 *
 * Uploads to the domain's mapped site as the asset named "favicon" via
 * the existing /api/sites/<host>/<slug>/assets endpoint. Effectively the
 * same backend as the SEO editor's favicon uploader — this surface just
 * exists because the operator asked for it (literal request: "Add option
 * in block domains to add a favicon").
 *
 * The favicon takes effect on the next site deploy (the renderer's
 * favicon resolver picks up assets named "favicon" of any extension).
 */
export default function DomainFaviconButton({
  hostId,
  slug,
  strings,
}: {
  hostId: string;
  slug: string;
  strings: {
    upload: string;
    uploading: string;
    ok: string;
    err: string;
  };
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setNote(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', 'favicon');
      const r = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/assets`,
        { method: 'POST', body: fd, credentials: 'same-origin' },
      );
      const j = (await r.json()) as { error?: string; detail?: string };
      if (!r.ok) {
        setNote({ text: j.detail ?? j.error ?? `HTTP ${r.status}`, ok: false });
        return;
      }
      setNote({ text: strings.ok, ok: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row" style={{ alignItems: 'center', gap: 6 }}>
      <label
        className="btn small secondary"
        style={{ cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
      >
        {busy ? strings.uploading : strings.upload}
        <input
          type="file"
          accept="image/png,image/x-icon,image/vnd.microsoft.icon,image/webp,image/jpeg,image/gif"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = '';
          }}
          style={{ display: 'none' }}
        />
      </label>
      {note && (
        <span
          className="small"
          style={{ color: note.ok ? '#16a34a' : '#dc2626' }}
        >
          {note.ok ? '✓' : '✗'}
        </span>
      )}
    </div>
  );
}
