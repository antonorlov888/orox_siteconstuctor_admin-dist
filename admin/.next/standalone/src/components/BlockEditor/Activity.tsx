'use client';

import type { ActivityBlock, ActivityVariant, ActivityLayout, LocalizedText } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';
import RichTextEditor from './RichTextEditor';
import ImageUpload from './ImageUpload';
import CtaSlotEditor from './CtaSlotEditor';

/**
 * Stage 3c — Text Section editor. Activity kept its schema `type` for
 * back-compat, but now owns more responsibility:
 *
 *   - variant: visual style (normal / quote / disclaimer / callout)
 *   - layout:  prose / image-left / image-right
 *   - image_ref: only used for image-* layouts
 *   - cta_slot: optional CTA button below the body
 *
 * v1 configs with none of the new fields render identically to pre-3c
 * via back-fill (default variant = 'normal', default layout = 'prose').
 *
 * Stage 3d — heading, rich_text, and bullets localise per active locale.
 */
export default function ActivityEditor({
  block,
  onChange,
  hostId,
  slug,
  strings,
}: {
  block: ActivityBlock;
  onChange: (next: ActivityBlock) => void;
  hostId: string;
  slug: string;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof ActivityBlock>(k: K, v: ActivityBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;

  const variant = block.variant ?? 'normal';
  const layout = block.layout ?? 'prose';
  const hasImage = layout === 'image-left' || layout === 'image-right';

  const heading = useLocalizedField(block.heading, (next) => set('heading', next));
  const richText = useLocalizedField(block.rich_text, (next) => set('rich_text', next));
  const bullets = useLocaleHelpers();

  return (
    <div>
      <div className="row">
        <label style={{ flex: 1 }}>
          <span>{s.activity_variant}</span>
          <select
            className="input"
            value={variant}
            onChange={(e) => set('variant', e.target.value as ActivityVariant)}
            title={s.activity_variant_title}
          >
            <option value="normal">{s.activity_variant_normal}</option>
            <option value="quote">{s.activity_variant_quote}</option>
            <option value="disclaimer">{s.activity_variant_disclaimer}</option>
            <option value="callout">{s.activity_variant_callout}</option>
          </select>
        </label>
        <label style={{ flex: 1 }}>
          <span>{s.activity_layout}</span>
          <select
            className="input"
            value={layout}
            onChange={(e) => set('layout', e.target.value as ActivityLayout)}
            title={s.activity_layout_title}
          >
            <option value="prose">{s.activity_layout_prose}</option>
            <option value="image-left">{s.activity_layout_image_left}</option>
            <option value="image-right">{s.activity_layout_image_right}</option>
          </select>
        </label>
      </div>
      <label>
        <span>{s.activity_heading}</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
        />
      </label>
      <label>
        <span>{s.activity_body}</span>
        <RichTextEditor
          value={richText.value}
          onChange={(html) => richText.onChange(html)}
          strings={s}
        />
      </label>
      {hasImage && (
        <ImageUpload
          hostId={hostId}
          slug={slug}
          label={s.activity_image}
          value={block.image_ref}
          onUploaded={(ref) => set('image_ref', ref)}
          onRemoved={() => set('image_ref', undefined)}
          strings={s}
        />
      )}
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>{s.activity_bullets}</h4>
          <div className="spacer" />
          <button
            className="btn small secondary"
            type="button"
            onClick={() => set('bullets', [...block.bullets, ''])}
          >
            {s.common_add}
          </button>
        </div>
        {block.bullets.map((b, i) => {
          const text = bullets.get(b);
          return (
            <div className="row" key={i} style={{ marginTop: 6 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                value={text}
                onChange={(e) => {
                  const next: LocalizedText = bullets.set(b, e.target.value);
                  const copy = [...block.bullets];
                  copy[i] = next;
                  set('bullets', copy);
                }}
              />
              <button
                type="button"
                className="btn small danger"
                onClick={() =>
                  set(
                    'bullets',
                    block.bullets.filter((_, j) => j !== i)
                  )
                }
              >
                {s.common_remove}
              </button>
            </div>
          );
        })}
      </div>
      <CtaSlotEditor
        value={block.cta_slot}
        onChange={(next) => set('cta_slot', next)}
        strings={s}
      />
    </div>
  );
}
