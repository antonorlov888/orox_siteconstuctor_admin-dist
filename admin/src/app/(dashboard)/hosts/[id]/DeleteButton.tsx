'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DeleteButton({ hostId }: { hostId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function doDelete() {
    if (!confirm('Remove this host from the admin registry? Site data on the host itself is NOT touched.')) return;
    setBusy(true);
    const res = await fetch(`/api/hosts/${hostId}`, { method: 'DELETE' });
    setBusy(false);
    if (!res.ok) {
      const t = await res.text();
      alert(`Failed: ${t}`);
      return;
    }
    router.push('/hosts');
    router.refresh();
  }

  return (
    <button className="btn small danger" onClick={doDelete} disabled={busy}>
      {busy ? 'Removing…' : 'Remove'}
    </button>
  );
}
