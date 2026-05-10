'use client';

import { useState } from 'react';
import type { DocumentsBlock, DocumentRow, LocalizedText } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

/**
 * Documents block editor.
 *
 * Enforces PDF-only on the client:
 *   1. <input accept="application/pdf">
 *   2. File.type check
 *   3. Reads first 5 bytes, rejects if not "%PDF-"
 *
 * The matching server-side check lives in
 * /api/sites/[host_id]/[slug]/documents/route.ts. Host-api re-validates.
 *
 * Stage 3d — block title and each row title localise per active locale.
 */

async function validatePdf(file: File): Promise<string | null> {
  if (file.type && file.type !== 'application/pdf') {
    return `Refused: Content-Type was "${file.type}", expected application/pdf.`;
  }
  const head = await file.slice(0, 5).arrayBuffer();
  const bytes = new Uint8Array(head);
  const magic = String.fromCharCode(...bytes);
  if (magic !== '%PDF-') {
    return 'Refused: file does not begin with the PDF magic header "%PDF-".';
  }
  return null;
}

export default function DocumentsEditor({
  block,
  onChange,
  hostId,
  slug,
  strings,
}: {
  block: DocumentsBlock;
  onChange: (next: DocumentsBlock) => void;
  hostId: string;
  slug: string;
  strings: BlockEditorStrings;
}) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = strings;

  function set<K extends keyof DocumentsBlock>(k: K, v: DocumentsBlock[K]) {
    onChange({ ...block, [k]: v });
  }

  const title = useLocalizedField(block.title, (next) => set('title', next));
  const rowTitle = useLocaleHelpers();

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    setErr(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const bad = await validatePdf(file);
    if (bad) {
      setErr(bad);
      return;
    }

    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file, file.name);
      const res = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/documents`,
        { method: 'POST', body: fd }
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`upload failed (${res.status}): ${body.slice(0, 200)}`);
      }
      const j = (await res.json()) as { file_ref: string };
      const row: DocumentRow = {
        id: crypto.randomUUID(),
        title: file.name.replace(/\.pdf$/i, ''),
        file_ref: j.file_ref,
        date: new Date().toISOString().slice(0, 10),
        size: file.size,
        mime: 'application/pdf',
      };
      set('rows', [...block.rows, row]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label>
        <span>{s.documents_title}</span>
        <input
          className="input"
          value={title.value}
          onChange={(e) => title.onChange(e.target.value)}
        />
      </label>

      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>{s.documents_section_heading}</h4>
          <div className="spacer" />
          <label className="btn small">
            {busy ? s.common_uploading : s.documents_upload_btn}
            <input
              type="file"
              accept="application/pdf"
              style={{ display: 'none' }}
              onChange={onPick}
              disabled={busy}
            />
          </label>
        </div>
        {err && <p className="error small">{err}</p>}
        {block.rows.length === 0 ? (
          <p className="dim small">{s.documents_empty}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{s.documents_col_title}</th>
                <th>{s.documents_col_file_ref}</th>
                <th>{s.documents_col_date}</th>
                <th>{s.documents_col_size}</th>
                <th title={s.documents_col_allow_download_help}>{s.documents_col_allow_download}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {block.rows.map((r, i) => (
                <tr key={r.id}>
                  <td>
                    <input
                      className="input"
                      value={rowTitle.get(r.title)}
                      onChange={(e) => {
                        const nextTitle: LocalizedText = rowTitle.set(r.title, e.target.value);
                        const copy = [...block.rows];
                        copy[i] = { ...copy[i], title: nextTitle };
                        set('rows', copy);
                      }}
                    />
                  </td>
                  <td className="mono small">{r.file_ref}</td>
                  <td className="mono small">{r.date ?? '—'}</td>
                  <td className="mono small">
                    {r.size != null ? `${Math.round(r.size / 1024)} KB` : '—'}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {/* v0.0.118 — per-doc allow_download flag. ON sends
                        Content-Disposition: attachment AND bypasses the
                        watermark-required gate, so the LP downloads the
                        raw un-stamped PDF. Hover over the column header
                        for the trade-off. */}
                    <input
                      type="checkbox"
                      checked={r.allow_download === true}
                      onChange={(e) => {
                        const copy = [...block.rows];
                        copy[i] = { ...copy[i], allow_download: e.target.checked };
                        set('rows', copy);
                      }}
                      title={r.allow_download
                        ? s.documents_allow_download_on
                        : s.documents_allow_download_off}
                    />
                  </td>
                  <td>
                    <button
                      className="btn small danger"
                      type="button"
                      onClick={() =>
                        set(
                          'rows',
                          block.rows.filter((_, j) => j !== i)
                        )
                      }
                    >
                      {s.common_remove}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
