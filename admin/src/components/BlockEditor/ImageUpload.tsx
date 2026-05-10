'use client';

import { useState, useRef, useCallback } from 'react';
import type { BlockEditorStrings } from './index';

/**
 * Stage 3a — shared image-upload UX for the Hero and TextImage block
 * editors.
 *
 * Uploads to POST /api/sites/:host_id/:slug/assets (the same endpoint the
 * Documents block already uses for PDFs, but with image MIME allow-list).
 * On success, returns the host-side path via onUploaded(file_ref). The
 * parent block editor is responsible for writing that ref into the right
 * block field (Hero.bg_image_ref, TextImage.image_ref, etc.).
 *
 * UX:
 *   - Click or drag-and-drop into a dashed dropzone to select a file.
 *   - Thumbnail preview of the currently-set image (fed in via `value`).
 *   - Replace / Remove buttons when an image is set.
 *   - Client-side guardrails: MIME allow-list + MAX_BYTES check before we
 *     hit the network. Server-side re-validates (assets route).
 */

// C-2 (2026-04-23): SVG excluded — see the matching block in the admin
// assets API route. Keep these allowlists in sync.
const ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;
const ACCEPT_ATTR = ACCEPT.join(',');
const MAX_BYTES = 5 * 1024 * 1024;

export interface ImageUploadProps {
  hostId: string;
  slug: string;
  /** Current image_ref / bg_image_ref value (file_ref). */
  value: string | undefined;
  /** Fired with the new file_ref on successful upload. */
  onUploaded: (fileRef: string) => void;
  /** Fired when the user clicks Remove. */
  onRemoved: () => void;
  /** Optional label for the dropzone header. Defaults to "Image". */
  label?: string;
  /** v0.0.120 — i18n bundle. Threaded from each block editor. */
  strings: BlockEditorStrings;
}

export default function ImageUpload({
  hostId,
  slug,
  value,
  onUploaded,
  onRemoved,
  label,
  strings,
}: ImageUploadProps) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const s = strings;
  const headerLabel = label ?? s.textimage_image; // generic "Image" fallback

  const upload = useCallback(
    async (file: File) => {
      setErr(null);
      if (!(ACCEPT as readonly string[]).includes(file.type)) {
        setErr(s.upload_unsupported_type.replace('{type}', file.type || 'unknown'));
        return;
      }
      if (file.size > MAX_BYTES) {
        setErr(
          s.upload_too_large
            .replace('{size}', String(Math.round(file.size / 1024 / 1024)))
            .replace('{limit}', String(MAX_BYTES / 1024 / 1024)),
        );
        return;
      }
      setBusy(true);
      try {
        const fd = new FormData();
        fd.append('file', file, file.name);
        const res = await fetch(
          `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/assets`,
          { method: 'POST', body: fd }
        );
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`upload failed (${res.status}): ${body.slice(0, 200)}`);
        }
        const j = (await res.json()) as { file_ref: string };
        onUploaded(j.file_ref);
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [hostId, slug, onUploaded, s.upload_unsupported_type, s.upload_too_large]
  );

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) void upload(f);
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void upload(f);
  }

  // The host-api serves uploaded assets at /assets/<name>.<ext> on the rendered
  // site — but admin doesn't proxy that path. For the thumbnail we do a
  // best-effort HTTPS preview via the asset path relative to the configured
  // site slug if it happens to be reachable; otherwise fall back to a plain
  // file-ref chip. The value is the file_ref returned by the upload route,
  // e.g. "/assets/foo.png". The host only serves it on the public site so
  // we can't embed it here directly — but we still show the ref text so the
  // user knows what's stored.
  const hasImage = !!value;

  return (
    <div className="card" style={{ marginTop: 8 }}>
      <div className="row">
        <h4 style={{ margin: 0 }}>{headerLabel}</h4>
        <div className="spacer" />
        <span className="dim small">{s.upload_accept_hint}</span>
      </div>

      {hasImage && (
        <div className="row" style={{ marginTop: 10, alignItems: 'flex-start' }}>
          <div
            style={{
              width: 120,
              height: 80,
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg-elev-2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--fg-dim)',
              fontSize: 12,
              flexShrink: 0,
            }}
            title={value}
          >
            {s.upload_image_set}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p className="mono small" style={{ margin: 0, wordBreak: 'break-all' }}>
              {value}
            </p>
            <div className="row" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn small secondary"
                onClick={() => inputRef.current?.click()}
                disabled={busy}
              >
                {busy ? s.common_uploading : s.upload_replace}
              </button>
              <button
                type="button"
                className="btn small danger"
                onClick={onRemoved}
                disabled={busy}
              >
                {s.upload_remove}
              </button>
            </div>
          </div>
        </div>
      )}

      {!hasImage && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          style={{
            marginTop: 10,
            padding: 24,
            border: `2px dashed ${dragOver ? 'var(--accent)' : 'var(--border)'}`,
            borderRadius: 8,
            textAlign: 'center',
            cursor: busy ? 'wait' : 'pointer',
            background: dragOver ? 'rgba(76, 141, 255, 0.08)' : 'transparent',
            color: 'var(--fg-dim)',
          }}
        >
          {busy ? s.common_uploading : s.upload_dropzone}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTR}
        style={{ display: 'none' }}
        onChange={onPick}
      />
      {err && <p className="error small" style={{ marginTop: 8 }}>{err}</p>}
    </div>
  );
}
