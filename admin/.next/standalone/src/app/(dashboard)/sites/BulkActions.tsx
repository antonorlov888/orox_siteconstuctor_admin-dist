'use client';

import { useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

/**
 * v0.0.87 — bulk-action client component for the sites list. Renders the
 * table itself so each row's checkbox can update a shared selection set.
 * The server page hands us the prepared row data + per-row View-live URLs.
 *
 * v0.0.130 — fully localised (table headers, buttons, tooltips, alerts).
 */

export interface BulkRow {
  hostId: string;
  hostLabel: string;
  slug: string;
  version: number | null;
  updatedAt: string | null;
  publicUrl: string | null;
  error?: string;
}

type Strings = UIStrings['pages'];

export default function BulkActions({ rows, strings }: { rows: BulkRow[]; strings: Strings }) {
  const t = strings;
  const exportable = rows.filter((r) => !r.error);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  function key(r: BulkRow): string { return `${r.hostId}|${r.slug}`; }
  function toggle(r: BulkRow): void {
    setSelected((prev) => {
      const next = new Set(prev);
      const k = key(r);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  }
  function toggleAll(): void {
    if (selected.size === exportable.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(exportable.map(key)));
    }
  }

  async function exportSelected(): Promise<void> {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const selections = Array.from(selected).map((k) => {
        const [host_id, slug] = k.split('|');
        return { host_id, slug };
      });
      const r = await fetch('/api/sites/bulk-export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ selections }),
        credentials: 'same-origin',
      });
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        alert(t.sitesBulkExportFailedTpl.replace('{error}', String(body.error || r.status)));
        return;
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const cd = r.headers.get('Content-Disposition') || '';
      const m = /filename="([^"]+)"/.exec(cd);
      a.download = m?.[1] ?? `sites-${new Date().toISOString().slice(0, 10)}.tar`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const failed = r.headers.get('X-FF-Bulk-Failures');
      if (failed && Number(failed) > 0) {
        alert(t.sitesBulkExportPartialFailTpl.replace('{failed}', String(failed)));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row" style={{ alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span className="dim small">
          {t.sitesSelectionCountTpl
            .replace('{selected}', String(selected.size))
            .replace('{total}', String(exportable.length))}
        </span>
        <span className="spacer" />
        <button type="button" className="btn small secondary" onClick={toggleAll} disabled={exportable.length === 0}>
          {selected.size === exportable.length && exportable.length > 0 ? t.sitesClearSelection : t.sitesSelectAll}
        </button>
        <button
          type="button"
          className="btn small"
          onClick={exportSelected}
          disabled={busy || selected.size === 0}
          title={t.sitesExportTooltip}
        >
          {busy
            ? t.sitesExportingBtn
            : t.sitesExportSelectedTpl.replace('{count}', String(selected.size))}
        </button>
      </div>

      <table>
        <thead>
          <tr>
            <th style={{ width: 28 }}>
              <input
                type="checkbox"
                checked={selected.size === exportable.length && exportable.length > 0}
                onChange={toggleAll}
                aria-label={t.sitesAriaSelectAll}
              />
            </th>
            <th>{t.sitesColHost}</th>
            <th>{t.sitesColSlug}</th>
            <th>{t.sitesColVersion}</th>
            <th>{t.sitesColUpdated}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                {!r.error && (
                  <input
                    type="checkbox"
                    checked={selected.has(key(r))}
                    onChange={() => toggle(r)}
                    aria-label={t.sitesAriaSelectRowTpl
                      .replace('{host}', r.hostLabel)
                      .replace('{slug}', r.slug)}
                  />
                )}
              </td>
              <td>{r.hostLabel}</td>
              <td className="mono">{r.slug}</td>
              <td className="mono">{r.version ?? '—'}</td>
              <td className="mono small">{r.updatedAt ?? (r.error ?? '—')}</td>
              <td>
                {r.error ? (
                  <span className="error small">{r.error}</span>
                ) : (
                  <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    <a className="btn small secondary" href={`/sites/${r.hostId}/${encodeURIComponent(r.slug)}`}>{t.sitesEdit}</a>
                    {r.publicUrl && (
                      <a
                        className="btn small secondary"
                        href={r.publicUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t.sitesViewLiveTitleTpl.replace('{url}', r.publicUrl)}
                      >
                        {t.sitesViewLive}
                      </a>
                    )}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
