'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/**
 * v0.0.9 — mark this site as the host's default (serves at `/` instead of
 * `/<slug>/`). POSTs to the admin API which SSHes into the host to update
 * /etc/ff-host/default-site and regenerates the nginx IP-fallback vhost.
 */
export default function MakeDefaultButton({
  hostId,
  slug,
}: {
  hostId: string;
  slug: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function click() {
    if (busy) return;
    if (!confirm(
      `Make "${slug}" the default site on this host?\n\nIt will serve at http://<host-ip>/ as well as /${slug}/.\nThe previous default (if any) will no longer serve at root.\nThis takes ~10s while nginx reloads on the host.`
    )) return;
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
      setNote('Default updated — host root now serves this site.');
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
        title="Serve this site at http://<host-ip>/ (in addition to /<slug>/)"
      >
        {busy ? 'Setting default…' : 'Make host default'}
      </button>
      {note && (
        <span className="small dim" style={{ marginLeft: 8 }}>
          {note}
        </span>
      )}
    </>
  );
}
