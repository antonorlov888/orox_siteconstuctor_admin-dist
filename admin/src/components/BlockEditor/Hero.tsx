'use client';

import type { HeroBlock } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';
import ImageUpload from './ImageUpload';
import CtaSlotEditor from './CtaSlotEditor';

export default function HeroEditor({
  block,
  onChange,
  hostId,
  slug,
  strings,
}: {
  block: HeroBlock;
  onChange: (next: HeroBlock) => void;
  hostId: string;
  slug: string;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof HeroBlock>(k: K, v: HeroBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const title = useLocalizedField(block.title, (next) => set('title', next));
  const subtitle = useLocalizedField(block.legal_subtitle, (next) =>
    // For optional fields, keep the `| undefined` semantics: empty plain
    // string stays as '' only when authoring the default locale in
    // single-language mode. For multi-language sites we keep the object.
    set('legal_subtitle', next === '' && typeof block.legal_subtitle !== 'object' ? undefined : next),
  );
  return (
    <div>
      <label>
        <span>{s.hero_title}</span>
        <input
          className="input"
          value={title.value}
          onChange={(e) => title.onChange(e.target.value)}
        />
      </label>
      <label>
        <span>{s.hero_legal_subtitle}</span>
        <input
          className="input"
          value={subtitle.value}
          onChange={(e) => subtitle.onChange(e.target.value)}
        />
      </label>
      <ImageUpload
        hostId={hostId}
        slug={slug}
        label={s.hero_bg_image}
        value={block.bg_image_ref}
        onUploaded={(ref) => set('bg_image_ref', ref)}
        onRemoved={() => set('bg_image_ref', undefined)}
        strings={s}
      />
      <label>
        <span>{s.hero_bg_image_ref}</span>
        <input
          className="input mono small"
          value={block.bg_image_ref ?? ''}
          onChange={(e) => set('bg_image_ref', e.target.value || undefined)}
          placeholder="/assets/hero.jpg"
        />
      </label>
      <label>
        <span>{s.hero_bg_color}</span>
        <input
          className="input"
          value={block.bg_color ?? ''}
          onChange={(e) => set('bg_color', e.target.value || undefined)}
          placeholder="#0f1115"
        />
      </label>
      <CtaSlotEditor
        value={block.cta_slot}
        onChange={(next) => set('cta_slot', next)}
        strings={s}
      />
    </div>
  );
}
