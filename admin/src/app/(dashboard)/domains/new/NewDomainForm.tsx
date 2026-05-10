'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

interface HostWithSlugs {
  id: string;
  label: string;
  ip: string;
  slugs: string[];
}

export default function NewDomainForm({
  hosts,
  strings,
}: {
  hosts: HostWithSlugs[];
  strings: Strings;
}) {
  const s = strings;
  const router = useRouter();
  const [hostId, setHostId] = useState(hosts[0]?.id ?? '');
  // iter-3 B12: when the selected host has at least one site, default
  // the slug to the first one and offer the rest in a dropdown. Operator
  // can switch to a free-text input via the "Other (type custom slug)"
  // sentinel when attaching a domain to a slug that doesn't exist on the
  // host yet (host-api will create it on first deploy).
  const initialSlugs = hosts[0]?.slugs ?? [];
  const [slug, setSlug] = useState(initialSlugs[0] ?? '');
  const [customSlug, setCustomSlug] = useState(initialSlugs.length === 0);
  const [fqdn, setFqdn] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preflight, setPreflight] = useState<string | null>(null);

  const selectedHost = useMemo(
    () => hosts.find((h) => h.id === hostId),
    [hosts, hostId],
  );
  const availableSlugs = selectedHost?.slugs ?? [];

  function onHostChange(nextId: string) {
    setHostId(nextId);
    const next = hosts.find((h) => h.id === nextId);
    const nextSlugs = next?.slugs ?? [];
    if (nextSlugs.length > 0) {
      setCustomSlug(false);
      setSlug(nextSlugs[0]);
    } else {
      setCustomSlug(true);
      setSlug('');
    }
  }

  if (hosts.length === 0) {
    return (
      <div className="card">
        <p className="error">{s.domainsNewNoActiveHosts}</p>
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
        <span>{s.domainsNewHostLabel}</span>
        <select
          className="input"
          value={hostId}
          onChange={(e) => onHostChange(e.target.value)}
        >
          {hosts.map((h) => (
            <option key={h.id} value={h.id}>
              {h.label} ({h.ip})
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{s.domainsNewFqdnLabel}</span>
        <input
          className="input"
          required
          value={fqdn}
          onChange={(e) => setFqdn(e.target.value.toLowerCase())}
          placeholder="spv.example.com"
        />
      </label>
      <label>
        <span>{s.domainsNewSlugLabel}</span>
        {availableSlugs.length > 0 ? (
          <select
            className="input"
            value={customSlug ? '__custom__' : slug}
            onChange={(e) => {
              const v = e.target.value;
              if (v === '__custom__') {
                setCustomSlug(true);
                setSlug('');
              } else {
                setCustomSlug(false);
                setSlug(v);
              }
            }}
          >
            {availableSlugs.map((sl) => (
              <option key={sl} value={sl}>
                {sl}
              </option>
            ))}
            <option value="__custom__">{s.domainsNewSlugCustomOption}</option>
          </select>
        ) : null}
        {(customSlug || availableSlugs.length === 0) && (
          <input
            className="input"
            required
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            placeholder="my-spv-01"
            style={{ marginTop: availableSlugs.length > 0 ? 6 : 0 }}
          />
        )}
        {availableSlugs.length === 0 && (
          <span className="dim small" style={{ display: 'block', marginTop: 4 }}>
            {s.domainsNewSlugNewHostHint}
          </span>
        )}
      </label>
      {err && <p className="error small">{err}</p>}
      {preflight && (
        <>
          <p className="dim small">{s.domainsNewPreflightDetails}</p>
          <pre>{preflight}</pre>
        </>
      )}
      <button className="btn" disabled={busy}>
        {busy ? s.domainsNewSubmitting : s.domainsNewSubmit}
      </button>
    </form>
  );
}
