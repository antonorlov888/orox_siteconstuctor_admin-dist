'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import ConfirmDialog from '@/components/ConfirmDialog';

interface DetachButtonStrings {
  detachBtn: string;
  titleTpl: string; // contains {fqdn}
  bodyTpl: string; // contains {fqdn}
  confirm: string;
  cancel: string;
}

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

export default function DetachButton({
  fqdn,
  strings,
}: {
  fqdn: string;
  strings?: DetachButtonStrings;
}) {
  const s: DetachButtonStrings = strings ?? {
    detachBtn: 'Detach',
    titleTpl: 'Detach {fqdn}?',
    bodyTpl:
      "This removes the admin's record of {fqdn} and stops routing requests through the host. " +
      'The site files on the host VM are NOT deleted, but visitors will no longer reach them at this FQDN.',
    confirm: 'Detach',
    cancel: 'Cancel',
  };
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
        {busy ? '…' : s.detachBtn}
      </button>
      <ConfirmDialog
        open={open}
        title={interpolate(s.titleTpl, { fqdn })}
        body={interpolate(s.bodyTpl, { fqdn })}
        confirmLabel={s.confirm}
        cancelLabel={s.cancel}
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
