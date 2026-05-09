'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import ConfirmDialog from '@/components/ConfirmDialog';

export default function DetachButton({ fqdn }: { fqdn: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function detach() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/domains/${encodeURIComponent(fqdn)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const t = await res.text();
        setErr(`Failed: ${t}`);
        return;
      }
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="btn small danger"
        onClick={() => setOpen(true)}
        disabled={busy}
      >
        {busy ? '…' : 'Detach'}
      </button>
      <ConfirmDialog
        open={open}
        title={`Detach ${fqdn}?`}
        body={`This removes the admin's record of ${fqdn} and stops routing requests through the host. The site files on the host VM are NOT deleted, but visitors will no longer reach them at this FQDN.`}
        confirmLabel="Detach"
        danger
        busy={busy}
        onConfirm={detach}
        onCancel={() => {
          if (!busy) {
            setOpen(false);
            setErr(null);
          }
        }}
      />
      {err && <p className="small" style={{ color: '#dc2626' }}>{err}</p>}
    </>
  );
}
