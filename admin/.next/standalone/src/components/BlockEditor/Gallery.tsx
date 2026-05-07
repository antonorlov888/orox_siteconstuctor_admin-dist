'use client';

import type { GalleryBlock, GalleryItem, GalleryLayout } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import ImageUpload from './ImageUpload';

/**
 * Stage 3c — Image Gallery editor. Layout picker (single / grid-2/3/4)
 * plus a per-image upload row. Each image can carry optional alt text and
 * a caption. The renderer uses a CSS :target lightbox — no JS dependency.
 *
 * Stage 3d — heading, alt text, caption localise.
 */
export default function GalleryEditor({
  block,
  onChange,
  hostId,
  slug,
}: {
  block: GalleryBlock;
  onChange: (next: GalleryBlock) => void;
  hostId: string;
  slug: string;
}) {
  function set<K extends keyof GalleryBlock>(k: K, v: GalleryBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  const field = useLocaleHelpers();

  function updateItem(i: number, patch: Partial<GalleryItem>): void {
    set('items', block.items.map((it, j) => (i === j ? { ...it, ...patch } : it)));
  }
  function addItem(): void {
    set('items', [...block.items, { ref: '' }]);
  }
  function removeItem(i: number): void {
    set('items', block.items.filter((_, j) => j !== i));
  }

  return (
    <div>
      <div className="row">
        <label style={{ flex: 2 }}>
          <span>Heading (optional)</span>
          <input
            className="input"
            value={heading.value}
            onChange={(e) => heading.onChange(e.target.value)}
          />
        </label>
        <label style={{ flex: 1, minWidth: 140 }}>
          <span>Layout</span>
          <select
            className="input"
            value={block.layout ?? 'grid-3'}
            onChange={(e) => set('layout', e.target.value as GalleryLayout)}
          >
            <option value="single">Single image</option>
            <option value="grid-2">Grid · 2 columns</option>
            <option value="grid-3">Grid · 3 columns</option>
            <option value="grid-4">Grid · 4 columns</option>
          </select>
        </label>
      </div>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>Images</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={addItem}>
            + add image
          </button>
        </div>
        {block.items.length === 0 && (
          <p className="dim small" style={{ marginTop: 8 }}>
            No images yet. Add one with the button above.
          </p>
        )}
        {block.items.map((item, i) => (
          <div key={i} className="card" style={{ marginTop: 8 }}>
            <div className="row">
              <strong style={{ fontSize: '.9em' }}>Image #{i + 1}</strong>
              <div className="spacer" />
              <button
                type="button"
                className="btn small danger"
                onClick={() => removeItem(i)}
              >
                remove
              </button>
            </div>
            <ImageUpload
              hostId={hostId}
              slug={slug}
              label="Source"
              value={item.ref || undefined}
              onUploaded={(ref) => updateItem(i, { ref })}
              onRemoved={() => updateItem(i, { ref: '' })}
            />
            <div className="row">
              <label style={{ flex: 1 }}>
                <span>Alt text (accessibility)</span>
                <input
                  className="input"
                  value={field.get(item.alt)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '' && typeof item.alt !== 'object') {
                      updateItem(i, { alt: undefined });
                    } else {
                      updateItem(i, { alt: field.set(item.alt, raw) });
                    }
                  }}
                />
              </label>
              <label style={{ flex: 1 }}>
                <span>Caption (optional)</span>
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
                />
              </label>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
