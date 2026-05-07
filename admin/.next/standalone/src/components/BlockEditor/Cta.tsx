'use client';

import type { CtaBlock, CtaButtonStyle, CtaButtonSize, CtaTarget } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';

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
}: {
  block: CtaBlock;
  onChange: (next: CtaBlock) => void;
}) {
  function set<K extends keyof CtaBlock>(k: K, v: CtaBlock[K]) {
    onChange({ ...block, [k]: v });
  }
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
        <span>Heading (optional)</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
          placeholder="Ready to invest?"
        />
      </label>
      <label>
        <span>Subheading (optional)</span>
        <input
          className="input"
          value={subheading.value}
          onChange={(e) => subheading.onChange(e.target.value)}
          placeholder="Request our prospectus to see full fund terms."
        />
      </label>
      <div className="row">
        <label style={{ flex: 2 }}>
          <span>Button label</span>
          <input
            className="input"
            value={label.value}
            onChange={(e) => label.onChange(e.target.value)}
            placeholder="Request prospectus"
          />
        </label>
        <label style={{ flex: 2 }}>
          <span>URL</span>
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
          <span>Style</span>
          <select
            className="input"
            value={block.button_style ?? 'primary'}
            onChange={(e) => set('button_style', e.target.value as CtaButtonStyle)}
          >
            <option value="primary">primary</option>
            <option value="secondary">secondary</option>
            <option value="ghost">ghost</option>
          </select>
        </label>
        <label style={{ flex: 1 }}>
          <span>Size</span>
          <select
            className="input"
            value={block.button_size ?? 'md'}
            onChange={(e) => set('button_size', e.target.value as CtaButtonSize)}
          >
            <option value="sm">small</option>
            <option value="md">medium</option>
            <option value="lg">large</option>
          </select>
        </label>
        <label style={{ flex: 1 }}>
          <span>Link target</span>
          <select
            className="input"
            value={block.target ?? '_self'}
            onChange={(e) => set('target', e.target.value as CtaTarget)}
          >
            <option value="_self">Same tab</option>
            <option value="_blank">New tab</option>
          </select>
        </label>
      </div>
    </div>
  );
}
