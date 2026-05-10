'use client';

import type { CtaSlot, LocalizedText } from '@/types/blocks';
import { useState } from 'react';
import { useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

/**
 * Stage 3c — reusable "Call to action (optional)" editor. Mounted in a
 * collapsible card at the bottom of the editors for hero / activity /
 * stats / team. Writes the whole `cta_slot` object (or undefined when
 * the user removes it) via `onChange`.
 *
 * Absent `cta_slot` is the common case — the panel starts collapsed to
 * keep the block editors readable.
 *
 * Stage 3d — label localises; URL stays plain.
 */
export default function CtaSlotEditor({
  value,
  onChange,
  strings,
}: {
  value: CtaSlot | undefined;
  onChange: (next: CtaSlot | undefined) => void;
  strings: BlockEditorStrings;
}) {
  const [open, setOpen] = useState<boolean>(!!value);
  const loc = useLocaleHelpers();
  const s = strings;

  function update<K extends keyof CtaSlot>(k: K, v: CtaSlot[K] | undefined): void {
    const base: CtaSlot = value ?? { label: '', url: '' };
    const next = { ...base, [k]: v };
    onChange(next);
  }

  const labelValue: LocalizedText = value?.label ?? '';
  return (
    <div className="card" style={{ marginTop: 12, borderStyle: 'dashed' }}>
      <div className="row">
        <button
          type="button"
          className="btn small secondary"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          {open ? '▾' : '▸'}
        </button>
        <h4 style={{ margin: 0 }}>
          {s.ctaslot_title} {value ? '' : s.common_optional}
        </h4>
        <div className="spacer" />
        {value && (
          <button
            type="button"
            className="btn small danger"
            onClick={() => {
              onChange(undefined);
              setOpen(false);
            }}
          >
            {s.ctaslot_remove}
          </button>
        )}
      </div>
      {open && (
        <div style={{ marginTop: 10 }}>
          <div className="row">
            <label style={{ flex: 2 }}>
              <span>{s.ctaslot_button_label}</span>
              <input
                className="input"
                value={loc.get(labelValue)}
                onChange={(e) => update('label', loc.set(labelValue, e.target.value))}
                placeholder={s.ctaslot_button_label_placeholder}
              />
            </label>
            <label style={{ flex: 1, minWidth: 130 }}>
              <span>{s.ctaslot_style}</span>
              <select
                className="input"
                value={value?.style ?? 'primary'}
                onChange={(e) => update('style', e.target.value as CtaSlot['style'])}
              >
                <option value="primary">{s.ctaslot_style_primary}</option>
                <option value="secondary">{s.ctaslot_style_secondary}</option>
              </select>
            </label>
          </div>
          <label>
            <span>{s.ctaslot_url}</span>
            <input
              className="input"
              value={value?.url ?? ''}
              onChange={(e) => update('url', e.target.value)}
              placeholder="https://example.com/contact"
            />
          </label>
          {value && (!loc.get(value.label) || !value.url) && (
            <p className="dim small" style={{ marginTop: 4 }}>
              {s.ctaslot_required_hint}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
