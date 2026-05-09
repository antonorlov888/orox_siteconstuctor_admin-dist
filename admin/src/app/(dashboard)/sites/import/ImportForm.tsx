'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

interface Host {
  id: string;
  label: string;
  ip: string;
}

const SLUG_RE = /^[a-z0-9-]{2,50}$/;

export default function ImportForm({ hosts }: { hosts: Host[] }) {
  const router = useRouter();
  const [hostId, setHostId] = useState(hosts[0]?.id ?? '');
  const [slugOverride, setSlugOverride] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{
    ok: boolean;
    slug: string;
    version: number;
    imported_from?: { host_label: string; slug: string; license_id: string; exported_at: string };
  } | null>(null);

  if (hosts.length === 0) {
    return (
      <div className="card">
        <p>No active hosts. Add a host VM first under <a href="/hosts">Hosts</a>.</p>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setResult(null);
    if (!file) {
      setErr('Pick a .orxsite file first.');
      return;
    }
    if (slugOverride && !SLUG_RE.test(slugOverride)) {
      setErr('Slug must be lowercase letters/digits/hyphens, 2–50 chars.');
      return;
    }
    setBusy(true);
    try {
      const params = new URLSearchParams({ host_id: hostId });
      if (slugOverride) params.set('slug', slugOverride);
      if (overwrite) params.set('overwrite', '1');
      const res = await fetch(`/api/sites/import?${params}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: file,
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        detail?: string;
        ok?: boolean;
        slug?: string;
        version?: number;
        imported_from?: {
          host_label: string;
          slug: string;
          license_id: string;
          exported_at: string;
        };
      };
      if (!res.ok || !json.ok) {
        setErr(json.detail ?? json.error ?? `HTTP ${res.status}`);
        return;
      }
      setResult({
        ok: true,
        slug: json.slug!,
        version: json.version!,
        imported_from: json.imported_from,
      });
      router.refresh();
    } catch (ex) {
      setErr((ex as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card" style={{ marginTop: 16, maxWidth: 720 }}>
      <label>
        <span>Target host</span>
        <select
          className="input"
          value={hostId}
          onChange={(e) => setHostId(e.target.value)}
          disabled={busy}
          required
        >
          {hosts.map((h) => (
            <option key={h.id} value={h.id}>
              {h.label} ({h.ip})
            </option>
          ))}
        </select>
      </label>

      <label>
        <span>.orxsite file</span>
        <input
          type="file"
          accept=".orxsite,application/octet-stream"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          disabled={busy}
          required
          style={{ marginTop: 4 }}
        />
        <p className="dim small" style={{ marginTop: 4 }}>
          The file you downloaded from <em>Site → Export .orxsite</em>. Signed; admin verifies the signature against your license before deploying.
        </p>
      </label>

      <label>
        <span>Slug on this host (optional)</span>
        <input
          className="input"
          value={slugOverride}
          onChange={(e) => setSlugOverride(e.target.value.toLowerCase())}
          placeholder="leave blank to use the slug from the file"
          maxLength={50}
          disabled={busy}
          spellCheck={false}
          style={{ fontFamily: 'monospace' }}
        />
        <p className="dim small" style={{ marginTop: 4 }}>
          Override the slug only if you want to import the same export into a different name (e.g. <code>staging</code> on top of an existing <code>prod</code>).
        </p>
      </label>

      <label className="row" style={{ alignItems: 'center', gap: 8, marginTop: 8 }}>
        <input
          type="checkbox"
          checked={overwrite}
          onChange={(e) => setOverwrite(e.target.checked)}
          disabled={busy}
        />
        <span className="small">
          Overwrite if a site with this slug already exists on the host
        </span>
      </label>

      {err && (
        <div className="card" style={{ marginTop: 12, borderColor: 'var(--danger, #d33)' }}>
          <p className="error small" style={{ margin: 0 }}>{err}</p>
        </div>
      )}

      {result && (
        <div className="card" style={{ marginTop: 12, borderColor: 'var(--ok, #070)' }}>
          <p style={{ color: 'var(--ok, #070)', margin: 0 }}>
            Imported <code>{result.slug}</code> (v{result.version}).{' '}
            <a href={`/sites/${hostId}/${encodeURIComponent(result.slug)}`} style={{ fontWeight: 600 }}>
              Open the site →
            </a>
          </p>
          {result.imported_from && (
            <p className="small dim" style={{ marginTop: 6 }}>
              Source: <code>{result.imported_from.host_label}/{result.imported_from.slug}</code>{' '}
              · license <code>{result.imported_from.license_id}</code>{' '}
              · exported {new Date(result.imported_from.exported_at).toLocaleString()}
            </p>
          )}
        </div>
      )}

      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn" type="submit" disabled={busy || !file}>
          {busy ? 'Importing…' : 'Import site'}
        </button>
      </div>
    </form>
  );
}
