'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import DOMPurify from 'isomorphic-dompurify';

/**
 * v0.0.32 — defense in depth. Renderer already sanitizes on emit, but if
 * the DB row was tampered (compromised DBA, restored-but-poisoned dump,
 * hostile co-tenant) an admin viewing the editor page would render the
 * payload via `el.innerHTML = value`. We sanitize on both the way IN
 * (component mount / value prop change) AND on the way OUT (handleInput
 * before bubbling to onChange) so neither the rendered DOM nor the
 * persisted DB value can ever carry script content from this surface.
 */
const ADMIN_RICH_TEXT_CONFIG = {
  ALLOWED_TAGS: ['b', 'strong', 'i', 'em', 'u', 'a', 'ul', 'ol', 'li', 'p', 'br', 'span', 'font'],
  ALLOWED_ATTR: ['href', 'target', 'rel', 'color', 'style'],
};

function sanitizeAdmin(html: string | null | undefined): string {
  if (!html) return '';
  return DOMPurify.sanitize(html, ADMIN_RICH_TEXT_CONFIG) as unknown as string;
}

/**
 * Stage 3a — minimal inline WYSIWYG for block rich_text fields.
 *
 * Scope constraints that shaped this component:
 *   - We cannot add TipTap (or any other editor framework) in this bug-fix
 *     sprint without a second npm install + build sweep we can't verify in
 *     this environment. Phase 3b can swap in TipTap if the product needs
 *     tables, images-in-text, or deeper formatting.
 *   - The stored shape is still a plain HTML string (the shared TextImage /
 *     Activity / Accordion blocks already declare rich_text / answer as
 *     string). Renderer-side DOMPurify already sanitizes these — all we
 *     change here is the set of admissible tags / attributes (see
 *     vms/renderer/src/blocks/sanitize.ts for the allow-list update).
 *
 * Feature set:
 *   - Bold / italic / underline toolbar (Cmd-B / Cmd-I / Cmd-U shortcuts
 *     via the browser's native behaviour on contentEditable elements).
 *   - 5 accent-color swatches drawn from the site theme. "Clear colour"
 *     reverts to default (black).
 *   - document.execCommand is deprecated but still supported across
 *     evergreen browsers; for an internal admin tool this is acceptable
 *     and avoids the heavier editor-framework dependency.
 *
 * Security:
 *   - v0.0.32: defense-in-depth DOMPurify sanitize on read AND write here,
 *     so a tampered DB row can't pwn an admin viewing the editor and a
 *     malicious paste can't persist script content. Renderer-side
 *     sanitize.ts remains the authoritative gate on emit.
 */

const COLOR_SWATCHES = [
  { label: 'Default', value: null },
  { label: 'Accent',   value: '#4c8dff' },
  { label: 'Success',  value: '#16a34a' },
  { label: 'Danger',   value: '#dc2626' },
  { label: 'Muted',    value: '#64748b' },
  { label: 'Brand',    value: '#0f1115' },
] as const;

export interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  /** Placeholder shown when the editor is empty. */
  placeholder?: string;
  /** Optional CSS min-height override. */
  minHeight?: number;
}

export default function RichTextEditor({
  value,
  onChange,
  placeholder = 'Write here…',
  minHeight = 120,
}: RichTextEditorProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [isFocused, setIsFocused] = useState(false);

  // Sync incoming value prop to DOM only when they differ. Skipping this
  // on every render preserves the cursor position while the user types.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const safe = sanitizeAdmin(value);
    if (el.innerHTML !== safe) {
      el.innerHTML = safe;
    }
  }, [value]);

  const handleInput = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // Sanitize on the way out so the DB never receives script content
    // even if execCommand was tricked into emitting it (e.g., paste).
    onChange(sanitizeAdmin(el.innerHTML));
  }, [onChange]);

  function exec(cmd: string, arg?: string) {
    // execCommand requires the content-editable element to be focused.
    ref.current?.focus();
    try {
      document.execCommand(cmd, false, arg);
    } catch {
      /* deprecated APIs can throw in quirks mode; ignore */
    }
    handleInput();
  }

  const toolbar: React.CSSProperties = {
    display: 'flex',
    gap: 4,
    padding: 6,
    borderBottom: '1px solid var(--border)',
    background: 'var(--bg-elev-2)',
    borderTopLeftRadius: 'var(--radius)',
    borderTopRightRadius: 'var(--radius)',
    flexWrap: 'wrap',
    alignItems: 'center',
  };
  const btn: React.CSSProperties = {
    padding: '4px 8px',
    background: 'transparent',
    color: 'var(--fg)',
    border: '1px solid transparent',
    borderRadius: 4,
    cursor: 'pointer',
    fontSize: 13,
    fontFamily: 'inherit',
    minWidth: 28,
  };

  return (
    <div
      style={{
        border: `1px solid ${isFocused ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 'var(--radius)',
        background: 'var(--bg)',
        outline: isFocused ? '2px solid var(--accent)' : 'none',
        outlineOffset: -1,
      }}
    >
      <div style={toolbar} role="toolbar" aria-label="Text formatting">
        <button type="button" title="Bold (Cmd/Ctrl-B)" style={{ ...btn, fontWeight: 700 }} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')}>B</button>
        <button type="button" title="Italic (Cmd/Ctrl-I)" style={{ ...btn, fontStyle: 'italic' }} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')}>I</button>
        <button type="button" title="Underline (Cmd/Ctrl-U)" style={{ ...btn, textDecoration: 'underline' }} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('underline')}>U</button>
        <span style={{ width: 1, height: 20, background: 'var(--border)', margin: '0 4px' }} />
        {COLOR_SWATCHES.map((s) => (
          <button
            key={s.label}
            type="button"
            title={`Colour: ${s.label}`}
            aria-label={`Text colour ${s.label}`}
            style={{
              ...btn,
              width: 24,
              height: 24,
              padding: 0,
              border: `1px solid ${s.value ?? 'var(--border)'}`,
              background: s.value ?? 'transparent',
              position: 'relative',
            }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (s.value == null) {
                // removeFormat strips every inline formatting including bold
                // — we only want to clear colour. execCommand('foreColor')
                // with 'inherit' does the right thing in modern browsers.
                exec('foreColor', 'inherit');
              } else {
                exec('foreColor', s.value);
              }
            }}
          >
            {s.value == null ? <span style={{ fontSize: 11, color: 'var(--fg-dim)' }}>×</span> : null}
          </button>
        ))}
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={handleInput}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        data-placeholder={placeholder}
        className="ff-rte-surface"
        style={{
          minHeight,
          padding: 10,
          lineHeight: 1.5,
          outline: 'none',
          whiteSpace: 'pre-wrap',
          wordWrap: 'break-word',
        }}
      />
    </div>
  );
}
