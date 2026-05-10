'use client';

import { useState } from 'react';
import type { DocumentSecurity, WatermarkMode } from '@/types/blocks';
import type { BlockEditorStrings } from './index';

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

function buildModeOptions(s: BlockEditorStrings): Array<{ value: WatermarkMode; label: string; help: string }> {
  return [
    { value: 'off',        label: s.docsec_mode_off_label,        help: s.docsec_mode_off_help },
    { value: 'corner',     label: s.docsec_mode_corner_label,     help: s.docsec_mode_corner_help },
    { value: 'compliance', label: s.docsec_mode_compliance_label, help: s.docsec_mode_compliance_help },
  ];
}

export default function DocumentSecurityPanel({
  documentSecurity,
  onChange,
  strings,
}: {
  documentSecurity: DocumentSecurity | undefined;
  onChange: (next: DocumentSecurity | undefined) => void;
  strings: BlockEditorStrings;
}) {
  const s = strings;
  const ds = documentSecurity ?? {};
  const mode: WatermarkMode = (ds.watermark_mode as WatermarkMode) ?? 'off';
  const color = ds.watermark_color ?? '';
  const allowPreviewAs = ds.allow_preview_as === true;
  const text = ds.watermark_text ?? '';

  const [colorDraft, setColorDraft] = useState(color);
  const [colorErr, setColorErr] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState(text);
  const modeOptions = buildModeOptions(s);

  function commit(next: DocumentSecurity): void {
    // Strip the whole field when settings are all-default — keeps the
    // deployed config minimal and round-trip-equivalent to pre-v0.0.77.
    const stripped: DocumentSecurity = {};
    if (next.watermark_mode && next.watermark_mode !== 'off') stripped.watermark_mode = next.watermark_mode;
    if (next.watermark_color && HEX_RE.test(next.watermark_color)) stripped.watermark_color = next.watermark_color;
    if (next.allow_preview_as) stripped.allow_preview_as = true;
    if (next.watermark_text && next.watermark_text.trim() !== '') stripped.watermark_text = next.watermark_text.trim().slice(0, 80);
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
      setColorErr(s.docsec_color_err.replace('{value}', next));
      return;
    }
    commit({ ...ds, watermark_color: next });
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row">
        <h3 style={{ margin: 0 }}>{s.docsec_title}</h3>
      </div>
      <p className="dim small" style={{ marginTop: 4 }}>
        {s.docsec_description}
      </p>

      <fieldset
        style={{ marginTop: 8, padding: 0, border: 0 }}
        aria-label={s.docsec_mode_legend}
      >
        <legend className="small dim" style={{ marginBottom: 6 }}>{s.docsec_mode_legend}</legend>
        {modeOptions.map((opt) => (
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
              {s.docsec_color_label}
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
              {s.docsec_color_hint}
            </span>
          </div>
          {colorErr && <p className="error small" style={{ marginTop: 4 }}>{colorErr}</p>}

          {/* v0.0.118 — custom caption suffix. Operator-supplied text
              appended to every page caption: case numbers, NDA refs,
              jurisdiction stamps. 80-char cap; sanitized server-side. */}
          <div style={{ marginTop: 12 }}>
            <label htmlFor="watermark-text" className="small">
              {s.docsec_text_label}
            </label>
            <input
              id="watermark-text"
              type="text"
              className="input"
              style={{ marginTop: 4, width: '100%' }}
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onBlur={() => commit({ ...ds, watermark_text: textDraft })}
              placeholder={s.docsec_text_placeholder}
              maxLength={80}
              aria-describedby="watermark-text-hint"
            />
            <p id="watermark-text-hint" className="dim small" style={{ marginTop: 4 }}>
              {s.docsec_text_hint}
            </p>
          </div>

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
              <span style={{ fontWeight: 600 }}>{s.docsec_preview_as_label}</span>
              <span className="dim small" style={{ display: 'block' }}>
                {s.docsec_preview_as_help}
              </span>
            </span>
          </label>
        </>
      )}
    </div>
  );
}
