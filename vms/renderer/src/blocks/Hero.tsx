import * as React from 'react';
import type { HeroBlock } from '../../../../shared/blocks';
import { CtaSlot } from './CtaSlot';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: HeroBlock; assetUrl: (ref?: string) => string | undefined }

export function Hero({ block, assetUrl }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const bg = assetUrl(block.bg_image_ref);
  const style: React.CSSProperties = {};
  if (block.bg_color) style.backgroundColor = block.bg_color;
  if (bg) style.backgroundImage = `url("${bg}")`;
  const title = pickLocale(block.title, lang, fallback);
  const subtitle = pickLocale(block.legal_subtitle, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-hero ff-pad-${block.style.padding}`}
      style={style}
    >
      <div className="ff-hero-inner">
        <h1 className="ff-hero-title">{title}</h1>
        {subtitle ? (
          <p className="ff-hero-subtitle">{subtitle}</p>
        ) : null}
        {block.cta_slot ? <CtaSlot slot={block.cta_slot} /> : null}
      </div>
    </section>
  );
}
