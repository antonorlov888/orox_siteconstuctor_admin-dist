'use client';

import type { LogosBlock, LogosItem } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';
import ImageUpload from './ImageUpload';

/**
 * Stage 3c — Logo / Trust Bar editor. Use for "Audited by PwC · Banked at
 * JPMorgan · Regulated by SEC" style rows. Logos render grayscale by
 * default and pop to full colour on hover (renderer rule).
 *
 * Stage 3d — heading + alt + caption localise.
 */
export default function LogosEditor({
  block,
  onChange,
  hostId,
  slug,
  strings,
}: {
  block: LogosBlock;
  onChange: (next: LogosBlock) => void;
  hostId: string;
  slug: string;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof LogosBlock>(k: K, v: LogosBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  const field = useLocaleHelpers();

  function updateItem(i: number, patch: Partial<LogosItem>): void {
    set('items', block.items.map((it, j) => (i === j ? { ...it, ...patch } : it)));
  }
  function addItem(): void {
    set('items', [...block.items, { ref: '', alt: '' }]);
  }
  function removeItem(i: number): void {
    set('items', block.items.filter((_, j) => j !== i));
  }

  return (
    <div>
      <label>
        <span>{s.logos_heading}</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
          placeholder={s.logos_heading_placeholder}
        />
      </label>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>{s.logos_logos}</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={addItem}>
            {s.logos_add_logo}
          </button>
        </div>
        {block.items.length === 0 && (
          <p className="dim small" style={{ marginTop: 8 }}>
            {s.logos_empty}
          </p>
        )}
        {block.items.map((item, i) => (
          <div key={i} className="card" style={{ marginTop: 8 }}>
            <div className="row">
              <strong style={{ fontSize: '.9em' }}>{s.logos_logo_n_prefix}{i + 1}</strong>
              <div className="spacer" />
              <button
                type="button"
                className="btn small danger"
                onClick={() => removeItem(i)}
              >
                {s.common_remove}
              </button>
            </div>
            <ImageUpload
              hostId={hostId}
              slug={slug}
              label={s.logos_image}
              value={item.ref || undefined}
              onUploaded={(ref) => updateItem(i, { ref })}
              onRemoved={() => updateItem(i, { ref: '' })}
              strings={s}
            />
            <div className="row">
              <label style={{ flex: 1 }}>
                <span>{s.logos_alt}</span>
                <input
                  className="input"
                  value={field.get(item.alt)}
                  onChange={(e) => updateItem(i, { alt: field.set(item.alt, e.target.value) })}
                  placeholder={s.logos_alt_placeholder}
                />
              </label>
              <label style={{ flex: 1 }}>
                <span>{s.logos_caption}</span>
                <input
                  className="input"
                  value={field.get(item.caption)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '' && typeof item.caption !== 'object') {
                      updateItem(i, { caption: undefined });
                    } else {
                      updateItem(i, { caption: field.set(item.caption, raw) });
                    }
                  }}
                  placeholder={s.logos_caption_placeholder}
                />
              </label>
            </div>
            <label>
              <span>{s.logos_link_url}</span>
              <input
                className="input"
                value={item.link_url ?? ''}
                onChange={(e) => updateItem(i, { link_url: e.target.value || undefined })}
                placeholder="https://pwc.com"
              />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}
