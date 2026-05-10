'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ResumeButton({
  hostId,
  label,
  busyLabel,
}: {
  hostId: string;
  label?: string;
  busyLabel?: string;
}) {
  const labelText = label ?? 'Resume bootstrap';
  const busyText = busyLabel ?? 'Resuming…';
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);

  async function resume() {
    setBusy(true);
    setErr(null);
    setLog('');
    try {
      const res = await fetch(`/api/hosts/${hostId}/resume`, { method: 'POST' });
      let buffered = '';
      if (res.body) {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = dec.decode(value, { stream: true });
          buffered += chunk;
          setLog((prev) => prev + chunk);
        }
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const errorLine = /\[admin\] ERROR: ([^\n]+)/.exec(buffered);
      if (errorLine) throw new Error(errorLine[1]);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="btn small secondary" onClick={resume} disabled={busy}>
        {busy ? busyText : labelText}
      </button>
      {err && <p className="error small" style={{ width: '100%' }}>{err}</p>}
      {log && (
        <div style={{ width: '100%', marginTop: 8 }}>
          <pre>{log}</pre>
        </div>
      )}
    </>
  );
}
