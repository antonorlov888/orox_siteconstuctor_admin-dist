'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import ConfirmDialog from '@/components/ConfirmDialog';

interface DeleteButtonStrings {
  removeBtn: string;
  removingBtn: string;
  title: string;
  body: string;
  confirm: string;
  cancel: string;
}

export default function DeleteButton({
  hostId,
  strings,
}: {
  hostId: string;
  strings?: DeleteButtonStrings;
}) {
  // Allow callers to omit strings (back-compat); fall back to English.
  const s: DeleteButtonStrings = strings ?? {
    removeBtn: 'Remove',
    removingBtn: 'Removing…',
    title: 'Remove this host?',
    body:
      'This is the most destructive action in the admin.\n\n' +
      '• The host record (encrypted SSH credentials, bearer token, audit) is wiped from the admin DB.\n' +
      '• All domain mappings and deploy history attached to this host are removed.\n' +
      '• Site files on the host VM itself are NOT touched. The VM keeps running and will keep serving its sites until you tear it down separately.\n\n' +
      'You will need to re-bootstrap if you want the admin to manage this host again.',
    confirm: 'Remove host',
    cancel: 'Cancel',
  };
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function doDelete() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/hosts/${hostId}`, { method: 'DELETE' });
      if (!res.ok) {
        const t = await res.text();
        setErr(`Failed: ${t}`);
        return;
      }
      setOpen(false);
      router.push('/hosts');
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
        {busy ? s.removingBtn : s.removeBtn}
      </button>
      <ConfirmDialog
        open={open}
        title={s.title}
        body={s.body}
        confirmLabel={s.confirm}
        cancelLabel={s.cancel}
        danger
        busy={busy}
        onConfirm={doDelete}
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
