'use client';

import { useState } from 'react';
import type { DocumentSecurity, WatermarkMode } from '@/types/blocks';

/**
 * v0.0.77 — per-site document security panel. Lives in the Design tab next
 * to LanguagesPanel and DesignEditor.
 *
 * Surfaces three knobs:
 *   1. Watermark mode (off / corner / compliance) — the only required
 *      decision; everything else is cosmetic.
 *   2. Watermark colour (hex) — defaults to a neutral grey when unset.
 *      Operators tune this when the corner overlay needs to show against
 *      a coloured PDF background.
 *   3. "Allow preview-as <email>" — opt-in toggle. When ON, the public
 *      token-mint endpoint accepts a `?viewer_email=` override (well-formed
 *      emails only) so the GP can demo "see what investor X sees" without
 *      the LP having to log in.
 *
 * Schema shape this writes:
 *   config.document_security = {
 *     watermark_mode: 'off' | 'corner' | 'compliance',
 *     watermark_color?: '#RRGGBB',
 *     allow_preview_as?: boolean,
 *   }
 *
 * When mode collapses to 'off' AND the cosmetic fields are at default we
 * strip the whole sub-object — keeps pre-v0.0.77 sites byte-equivalent.
 */

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const MODE_OPTIONS: Array<{ value: WatermarkMode; label: string; help: string }> = [
  {
    value: 'off',
    label: 'Off',
    help: 'No overlay. PDFs stream as uploaded.',
  },
  {
    value: 'corner',
    label: 'Corner',
    help: 'Bottom-right caption per page: viewer email · timestamp · masked IP.',
  },
  {
    value: 'compliance',
    label: 'Compliance',
    help: 'Top-AND-bottom caption on every page. Harder to crop without obvious damage.',
  },
];

export default function DocumentSecurityPanel({
  documentSecurity,
  onChange,
}: {
  documentSecurity: DocumentSecurity | undefined;
  onChange: (next: DocumentSecurity | undefined) => void;
}) {
  const ds = documentSecurity ?? {};
  const mode: WatermarkMode = (ds.watermark_mode as WatermarkMode) ?? 'off';
  const color = ds.watermark_color ?? '';
  const allowPreviewAs = ds.allow_preview_as === true;

  const [colorDraft, setColorDraft] = useState(color);
  const [colorErr, setColorErr] = useState<string | null>(null);

  function commit(next: DocumentSecurity): void {
    // Strip the whole field when settings are all-default — keeps the
    // deployed config minimal and round-trip-equivalent to pre-v0.0.77.
    const stripped: DocumentSecurity = {};
    if (next.watermark_mode && next.watermark_mode !== 'off') stripped.watermark_mode = next.watermark_mode;
    if (next.watermark_color && HEX_RE.test(next.watermark_color)) stripped.watermark_color = next.watermark_color;
    if (next.allow_preview_as) stripped.allow_preview_as = true;
    if (Object.keys(stripped).length === 0) {
      onChange(undefined);
    } else {
      onChange(stripped);
    }
  }

  function setMode(next: WatermarkMode): void {
    commit({ ...ds, watermark_mode: next });
  }

  function commitColor(): void {
    setColorErr(null);
    const next = colorDraft.trim();
    if (next === '') {
      // Empty input = revert to default colour.
      commit({ ...ds, watermark_color: undefined });
      return;
    }
    if (!HEX_RE.test(next)) {
      setColorErr(`"${next}" is not a 6-digit hex colour (example: #888888).`);
      return;
    }
    commit({ ...ds, watermark_color: next });
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row">
        <h3 style={{ margin: 0 }}>Document security</h3>
      </div>
      <p className="dim small" style={{ marginTop: 4 }}>
        Embed a per-viewer caption (email · timestamp · masked IP) on every
        rendered PDF page. Watermarking is applied server-side at view time,
        so the host never hands out an un-stamped copy. While watermarking
        is on, direct PDF download is refused (<code className="mono">/pdf-stream</code>
        returns <code className="mono">403 watermark_required</code>).
      </p>

      <fieldset
        style={{ marginTop: 8, padding: 0, border: 0 }}
        aria-label="Watermark mode"
      >
        <legend className="small dim" style={{ marginBottom: 6 }}>Watermark mode</legend>
        {MODE_OPTIONS.map((opt) => (
          <label
            key={opt.value}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              padding: '6px 0',
              cursor: 'pointer',
            }}
          >
            <input
              type="radio"
              name="watermark-mode"
              value={opt.value}
              checked={mode === opt.value}
              onChange={() => setMode(opt.value)}
              style={{ marginTop: 3 }}
            />
            <span>
              <span style={{ fontWeight: 600 }}>{opt.label}</span>
              <span className="dim small" style={{ display: 'block' }}>
                {opt.help}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {mode !== 'off' && (
        <>
          <div className="row" style={{ marginTop: 12, alignItems: 'center', gap: 8 }}>
            <label htmlFor="watermark-color" className="small">
              Caption colour
            </label>
            <input
              id="watermark-color"
              type="text"
              className="input mono"
              style={{ width: 110 }}
              value={colorDraft}
              onChange={(e) => setColorDraft(e.target.value)}
              onBlur={commitColor}
              placeholder="#888888"
              aria-describedby="watermark-color-hint"
            />
            <span
              aria-hidden="true"
              style={{
                width: 22,
                height: 22,
                borderRadius: 4,
                border: '1px solid var(--border)',
                background: HEX_RE.test(colorDraft) ? colorDraft : '#888888',
              }}
            />
            <span id="watermark-color-hint" className="dim small">
              Leave blank for the default neutral grey.
            </span>
          </div>
          {colorErr && <p className="error small" style={{ marginTop: 4 }}>{colorErr}</p>}

          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              marginTop: 12,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={allowPreviewAs}
              onChange={(e) => commit({ ...ds, allow_preview_as: e.target.checked })}
              style={{ marginTop: 3 }}
            />
            <span>
              <span style={{ fontWeight: 600 }}>Allow operator &ldquo;preview as &lt;email&gt;&rdquo;</span>
              <span className="dim small" style={{ display: 'block' }}>
                The public token-mint endpoint accepts an explicit
                <code className="mono"> viewer_email </code>
                override. Use this to demo &ldquo;here&apos;s what investor@example.com
                sees&rdquo; without logging in as them. Off by default — every
                anonymous viewer is stamped as
                <code className="mono"> anonymous@&lt;ip&gt;</code>.
              </span>
            </span>
          </label>
        </>
      )}
    </div>
  );
}
