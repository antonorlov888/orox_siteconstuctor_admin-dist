'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * v0.0.9 — mark this site as the host's default (serves at `/` instead of
 * `/<slug>/`). POSTs to the admin API which SSHes into the host to update
 * /etc/ff-host/default-site and regenerates the nginx IP-fallback vhost.
 *
 * v0.0.130 — fully localised.
 */
export default function MakeDefaultButton({
  hostId,
  slug,
  strings,
}: {
  hostId: string;
  slug: string;
  strings: Strings;
}) {
  const t = strings;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function click() {
    if (busy) return;
    if (!confirm(t.siteEditorMakeDefaultConfirmTpl.split('{slug}').join(slug))) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/default`,
        { method: 'POST' }
      );
      const j = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        detail?: string;
      };
      if (!r.ok || !j.ok) {
        setNote(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setNote(t.siteEditorMakeDefaultOk);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn secondary"
        onClick={click}
        disabled={busy}
        title={t.siteEditorMakeDefaultTitle}
      >
        {busy ? t.siteEditorSettingDefault : t.siteEditorMakeDefault}
      </button>
      {note && (
        <span className="small dim" style={{ marginLeft: 8 }}>
          {note}
        </span>
      )}
    </>
  );
}
