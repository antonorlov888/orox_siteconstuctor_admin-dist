'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

interface Host {
  id: string;
  label: string;
  ip: string;
  /** v0.0.10 — server-side flag: true if this host has zero sites yet.
   *  When true, the slug input gets a "home" default so the first-site
   *  flow requires zero typing and the site auto-becomes the host default. */
  isEmpty: boolean;
}

type Tab = 'new' | 'import';

// Default slug suggested when the selected host is empty. Stays short so
// the auto-generated URL `/home/` alongside the root `/` is also tidy.
const SUGGESTED_FIRST_SLUG = 'home';

export default function NewSiteForm({ hosts, strings }: { hosts: Host[]; strings: Strings }) {
  const s = strings;
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('new');
  const [hostId, setHostId] = useState(hosts[0]?.id ?? '');
  const [slug, setSlug] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Import-tab state.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importSlug, setImportSlug] = useState('');
  const [importOverwrite, setImportOverwrite] = useState(false);
  const [importInfo, setImportInfo] = useState<string | null>(null);

  async function doImport(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setImportInfo(null);
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      setErr(s.sitesNewImportPickFirst);
      return;
    }
    setBusy(true);
    try {
      const qs = new URLSearchParams();
      qs.set('host_id', hostId);
      if (importSlug.trim()) qs.set('slug', importSlug.trim().toLowerCase());
      if (importOverwrite) qs.set('overwrite', '1');
      const r = await fetch(`/api/sites/import?${qs.toString()}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: await file.arrayBuffer(),
      });
      const j = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        slug?: string;
        imported_from?: { host_label: string; slug: string; exported_at: string };
        error?: string;
        detail?: string;
      };
      if (!r.ok || !j.ok) {
        setErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setImportInfo(
        s.sitesNewImportedFromTpl
          .replace('{label}', j.imported_from?.host_label ?? '')
          .replace('{slug}', j.imported_from?.slug ?? '')
          .replace('{at}', j.imported_from?.exported_at?.slice(0, 19) ?? '?'),
      );
      setTimeout(() => {
        router.push(`/sites/${hostId}/${encodeURIComponent(j.slug!)}`);
      }, 500);
    } finally {
      setBusy(false);
    }
  }

  const selectedHost = useMemo(
    () => hosts.find((h) => h.id === hostId),
    [hosts, hostId]
  );
  const suggestedSlug = selectedHost?.isEmpty ? SUGGESTED_FIRST_SLUG : '';
  // If the user hasn't typed anything, submit uses the suggestion.
  const effectiveSlug = slug.trim() || suggestedSlug;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!/^[a-z0-9-]{2,50}$/.test(effectiveSlug)) {
      setErr(s.sitesNewSlugErr);
      return;
    }
    setBusy(true);
    const res = await fetch('/api/sites', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ host_id: hostId, slug: effectiveSlug }),
    });
    setBusy(false);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setErr(j.error ?? `HTTP ${res.status}`);
      return;
    }
    router.push(`/sites/${hostId}/${encodeURIComponent(effectiveSlug)}`);
  }

  if (hosts.length === 0) {
    return (
      <div className="card">
        <p className="error">
          {s.sitesNewNoActiveHosts} <a href="/hosts/new">{s.sitesNewAddOneFirst}</a>.
        </p>
      </div>
    );
  }

  const hostSelect = (
    <label>
      <span>{s.sitesNewHostLabel}</span>
      <select
        className="input"
        value={hostId}
        onChange={(e) => setHostId(e.target.value)}
      >
        {hosts.map((h) => (
          <option key={h.id} value={h.id}>
            {h.label} — {h.ip}
            {h.isEmpty ? ` ${s.sitesNewHostEmptySuffix}` : ''}
          </option>
        ))}
      </select>
      <p className="dim small" style={{ marginTop: 4 }}>
        {s.sitesNewHostHelp}
      </p>
    </label>
  );

  if (tab === 'import') {
    return (
      <>
        <div className="row" style={{ gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setTab('new')}
          >
            {s.sitesNewBtnCreateNew}
          </button>
          <button type="button" className="btn small" disabled>
            {s.sitesNewBtnImport}
          </button>
        </div>
        <form onSubmit={doImport} className="card">
          {hostSelect}
          <label>
            <span>{s.sitesNewImportFileLabel}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".orxsite,application/octet-stream"
              required
              disabled={busy}
              className="input"
              style={{ padding: 4 }}
            />
            <p className="dim small" style={{ marginTop: 4 }}>{s.sitesNewImportFileHelp}</p>
          </label>
          <label>
            <span>{s.sitesNewImportTargetSlugLabel}</span>
            <input
              className="input"
              value={importSlug}
              onChange={(e) => setImportSlug(e.target.value.toLowerCase())}
              placeholder={s.sitesNewImportTargetSlugPlaceholder}
              pattern="[a-z0-9-]{2,50}"
              disabled={busy}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={importOverwrite}
              onChange={(e) => setImportOverwrite(e.target.checked)}
              disabled={busy}
            />
            <span className="small">{s.sitesNewImportOverwrite}</span>
          </label>
          {err && <p className="error small">{err}</p>}
          {importInfo && <p className="small" style={{ color: '#16a34a' }}>{importInfo}</p>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" disabled={busy}>
              {busy ? s.sitesNewImportImporting : s.sitesNewImportSubmit}
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={busy}
              onClick={() => router.push('/sites')}
            >
              {s.sitesNewCancel}
            </button>
          </div>
        </form>
      </>
    );
  }

  return (
    <>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        <button type="button" className="btn small" disabled>
          {s.sitesNewBtnCreateNew}
        </button>
        <button
          type="button"
          className="btn secondary small"
          onClick={() => setTab('import')}
        >
          {s.sitesNewBtnImport}
        </button>
      </div>
      <form onSubmit={submit} className="card">
        {hostSelect}
      <label>
        <span>
          {s.sitesNewSlugLabel}
          {suggestedSlug && (
            <span className="dim small" style={{ marginLeft: 6 }}>
              {s.sitesNewSlugSuggestion.replace('{slug}', suggestedSlug)}
            </span>
          )}
        </span>
        <input
          className="input"
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase())}
          placeholder={suggestedSlug || 'my-spv-01'}
          // Only require a non-empty value when we don't have a suggestion
          // to fall back on. HTML `required` + empty string + non-empty
          // suggestion would refuse to submit; drop it in that case.
          required={!suggestedSlug}
          pattern="[a-z0-9-]{2,50}"
          title={s.sitesNewSlugTitle}
        />
        <p className="dim small" style={{ marginTop: 4 }}>
          {s.sitesNewSlugUrlLabel}
          <br />
          <strong>{s.sitesNewSlugUrlFirst}</strong>{' '}
          <code>{`http://<host-ip>/`}</code>{' '}
          ({s.sitesNewSlugUrlAlsoReachable}{' '}
          <code>{`/${effectiveSlug || '<slug>'}/`}</code>)
          <br />
          <strong>{s.sitesNewSlugUrlAdditional}</strong>{' '}
          <code>{`http://<host-ip>/${effectiveSlug || '<slug>'}/`}</code>
          <br />
          <strong>{s.sitesNewSlugUrlDomain}</strong>{' '}
          <code>{`https://<domain>/`}</code>
          <br />
          {s.sitesNewSlugUrlPattern}
        </p>
      </label>
      {err && <p className="error small">{err}</p>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" disabled={busy}>
          {busy ? s.sitesNewCreatingBtn : s.sitesNewCreateBtn}
        </button>
        <button
          type="button"
          className="btn secondary"
          disabled={busy}
          onClick={() => router.push('/sites')}
        >
          {s.sitesNewCancel}
        </button>
      </div>
      </form>
    </>
  );
}
