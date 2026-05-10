'use client';

import type { CtaBlock, CtaButtonStyle, CtaButtonSize, CtaTarget } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

/**
 * Stage 3c — standalone CTA editor. Distinct from the optional cta_slot
 * that lives inside hero / activity / stats / team — this block owns a
 * whole section with centered layout, optional heading + subheading,
 * and a full-size button.
 *
 * Stage 3d — heading, subheading, label localise.
 */
export default function CtaEditor({
  block,
  onChange,
  strings,
}: {
  block: CtaBlock;
  onChange: (next: CtaBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof CtaBlock>(k: K, v: CtaBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  const subheading = useLocalizedField(block.subheading, (next) =>
    set('subheading', next === '' && typeof block.subheading !== 'object' ? undefined : next),
  );
  const label = useLocalizedField(block.label, (next) => set('label', next));
  return (
    <div>
      <label>
        <span>{s.cta_heading}</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
          placeholder={s.cta_heading_placeholder}
        />
      </label>
      <label>
        <span>{s.cta_subheading}</span>
        <input
          className="input"
          value={subheading.value}
          onChange={(e) => subheading.onChange(e.target.value)}
          placeholder={s.cta_subheading_placeholder}
        />
      </label>
      <div className="row">
        <label style={{ flex: 2 }}>
          <span>{s.cta_button_label}</span>
          <input
            className="input"
            value={label.value}
            onChange={(e) => label.onChange(e.target.value)}
            placeholder={s.cta_button_label_placeholder}
          />
        </label>
        <label style={{ flex: 2 }}>
          <span>{s.cta_url}</span>
          <input
            className="input"
            value={block.url}
            onChange={(e) => set('url', e.target.value)}
            placeholder="https://example.com/contact"
          />
        </label>
      </div>
      <div className="row">
        <label style={{ flex: 1 }}>
          <span>{s.cta_style}</span>
          <select
            className="input"
            value={block.button_style ?? 'primary'}
            onChange={(e) => set('button_style', e.target.value as CtaButtonStyle)}
          >
            <option value="primary">{s.cta_style_primary}</option>
            <option value="secondary">{s.cta_style_secondary}</option>
            <option value="ghost">{s.cta_style_ghost}</option>
          </select>
        </label>
        <label style={{ flex: 1 }}>
          <span>{s.cta_size}</span>
          <select
            className="input"
            value={block.button_size ?? 'md'}
            onChange={(e) => set('button_size', e.target.value as CtaButtonSize)}
          >
            <option value="sm">{s.cta_size_sm}</option>
            <option value="md">{s.cta_size_md}</option>
            <option value="lg">{s.cta_size_lg}</option>
          </select>
        </label>
        <label style={{ flex: 1 }}>
          <span>{s.cta_target}</span>
          <select
            className="input"
            value={block.target ?? '_self'}
            onChange={(e) => set('target', e.target.value as CtaTarget)}
          >
            <option value="_self">{s.cta_target_self}</option>
            <option value="_blank">{s.cta_target_blank}</option>
          </select>
        </label>
      </div>
    </div>
  );
}
