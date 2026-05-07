'use client';

import type { TextImageBlock } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import ImageUpload from './ImageUpload';
import RichTextEditor from './RichTextEditor';

export default function TextImageEditor({
  block,
  onChange,
  hostId,
  slug,
}: {
  block: TextImageBlock;
  onChange: (next: TextImageBlock) => void;
  hostId: string;
  slug: string;
}) {
  function set<K extends keyof TextImageBlock>(k: K, v: TextImageBlock[K]) {
    onChange({ ...block, [k]: v });
  }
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
        <strong>Deprecated.</strong> Use <em>Text Section</em> with layout = <em>image-left</em> or <em>image-right</em> instead — same shape, plus variant/CTA support.
      </p>
      <label>
        <span>Heading</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
        />
      </label>
      <label>
        <span>Body text</span>
        <RichTextEditor
          value={richText.value}
          onChange={(html) => richText.onChange(html)}
          placeholder="Write the body text here. Use the toolbar for bold, italic, underline, and colour."
        />
      </label>
      <ImageUpload
        hostId={hostId}
        slug={slug}
        label="Image"
        value={block.image_ref}
        onUploaded={(ref) => set('image_ref', ref)}
        onRemoved={() => set('image_ref', undefined)}
      />
      <div className="row">
        <label style={{ flex: 2 }}>
          <span>Image ref (advanced — edit directly if pasting from another site)</span>
          <input
            className="input mono small"
            value={block.image_ref ?? ''}
            onChange={(e) => set('image_ref', e.target.value || undefined)}
            placeholder="/assets/foo.png"
          />
        </label>
        <label style={{ flex: 1 }}>
          <span>Layout</span>
          <select
            className="input"
            value={block.layout}
            onChange={(e) => set('layout', e.target.value as TextImageBlock['layout'])}
          >
            <option value="image-left">image-left</option>
            <option value="image-right">image-right</option>
          </select>
        </label>
      </div>
    </div>
  );
}
