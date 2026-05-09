'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function NewDomainForm({
  hosts,
}: {
  hosts: { id: string; label: string; ip: string }[];
}) {
  const router = useRouter();
  const [hostId, setHostId] = useState(hosts[0]?.id ?? '');
  const [slug, setSlug] = useState('');
  const [fqdn, setFqdn] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preflight, setPreflight] = useState<string | null>(null);

  if (hosts.length === 0) {
    return (
      <div className="card">
        <p className="error">No active hosts available.</p>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setPreflight(null);
    setBusy(true);
    try {
      const res = await fetch('/api/domains', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fqdn, slug, host_id: hostId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (j.preflight) setPreflight(JSON.stringify(j.preflight, null, 2));
        throw new Error(j.error ?? `HTTP ${res.status}`);
      }
      router.push('/domains');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card">
      <label>
        <span>Host</span>
        <select
          className="input"
          value={hostId}
          onChange={(e) => setHostId(e.target.value)}
        >
          {hosts.map((h) => (
            <option key={h.id} value={h.id}>
              {h.label} ({h.ip})
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>FQDN</span>
        <input
          className="input"
          required
          value={fqdn}
          onChange={(e) => setFqdn(e.target.value.toLowerCase())}
          placeholder="spv.example.com"
        />
      </label>
      <label>
        <span>Site slug</span>
        <input
          className="input"
          required
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase())}
          placeholder="my-spv-01"
        />
      </label>
      {err && <p className="error small">{err}</p>}
      {preflight && (
        <>
          <p className="dim small">DNS preflight details:</p>
          <pre>{preflight}</pre>
        </>
      )}
      <button className="btn" disabled={busy}>
        {busy ? 'Checking DNS and calling host…' : 'Attach domain'}
      </button>
    </form>
  );
}
