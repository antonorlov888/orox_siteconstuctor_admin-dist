'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DetachButton({ fqdn }: { fqdn: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function detach() {
    if (!confirm(`Detach ${fqdn}?`)) return;
    setBusy(true);
    const res = await fetch(`/api/domains/${encodeURIComponent(fqdn)}`, {
      method: 'DELETE',
    });
    setBusy(false);
    if (!res.ok) {
      const t = await res.text();
      alert(`Failed: ${t}`);
      return;
    }
    router.refresh();
  }
  return (
    <button className="btn small danger" onClick={detach} disabled={busy}>
      {busy ? '…' : 'Detach'}
    </button>
  );
}
