'use client';

import type { TextImageBlock } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';
import ImageUpload from './ImageUpload';
import RichTextEditor from './RichTextEditor';

export default function TextImageEditor({
  block,
  onChange,
  hostId,
  slug,
  strings,
}: {
  block: TextImageBlock;
  onChange: (next: TextImageBlock) => void;
  hostId: string;
  slug: string;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof TextImageBlock>(k: K, v: TextImageBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const heading = useLocalizedField(block.heading, (next) => set('heading', next));
  const richText = useLocalizedField(block.rich_text, (next) => set('rich_text', next));
  return (
    <div>
      {/* Stage 3c §12.3 — Text+Image is deprecated in favour of Text Section
          (activity) with layout = image-left / image-right. Existing sites
          keep rendering, but this hint nudges authors to migrate. */}
      <p
        className="dim small"
        style={{
          background: 'var(--bg-elev-2, #2a2d33)',
          padding: '8px 12px',
          borderRadius: 6,
          borderLeft: '3px solid var(--accent, #4c8dff)',
          marginTop: 0,
          marginBottom: 12,
        }}
      >
        {s.textimage_deprecated}
      </p>
      <label>
        <span>{s.textimage_heading}</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
        />
      </label>
      <label>
        <span>{s.textimage_body}</span>
        <RichTextEditor
          value={richText.value}
          onChange={(html) => richText.onChange(html)}
          placeholder={s.textimage_body_placeholder}
          strings={s}
        />
      </label>
      <ImageUpload
        hostId={hostId}
        slug={slug}
        label={s.textimage_image}
        value={block.image_ref}
        onUploaded={(ref) => set('image_ref', ref)}
        onRemoved={() => set('image_ref', undefined)}
        strings={s}
      />
      <div className="row">
        <label style={{ flex: 2 }}>
          <span>{s.textimage_image_ref}</span>
          <input
            className="input mono small"
            value={block.image_ref ?? ''}
            onChange={(e) => set('image_ref', e.target.value || undefined)}
            placeholder="/assets/foo.png"
          />
        </label>
        <label style={{ flex: 1 }}>
          <span>{s.textimage_layout}</span>
          <select
            className="input"
            value={block.layout}
            onChange={(e) => set('layout', e.target.value as TextImageBlock['layout'])}
          >
            <option value="image-left">{s.textimage_layout_left}</option>
            <option value="image-right">{s.textimage_layout_right}</option>
          </select>
        </label>
      </div>
    </div>
  );
}
