import * as React from 'react';
import type { CtaBlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: CtaBlock }

/**
 * Stage 3c — standalone Call-to-Action block. Distinct from the optional
 * `cta_slot` embedded in hero / activity / stats / team — this block owns
 * its own section with centered layout and optional heading + subheading.
 *
 * Button visual variant (primary / secondary / ghost) lives under
 * `button_style` so BlockBase.style (the inline padding/bg_color object)
 * doesn't collide.
 *
 * Stage 3d — heading, subheading, and label localise.
 */
export function Cta({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const variant = block.button_style ?? 'primary';
  const size = block.button_size ?? 'md';
  const target = block.target ?? '_self';
  const rel = target === '_blank' ? 'noopener noreferrer' : undefined;
  const heading = pickLocale(block.heading, lang, fallback);
  const subheading = pickLocale(block.subheading, lang, fallback);
  const label = pickLocale(block.label, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-cta-block ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-cta-block-inner">
        {heading ? <h2 className="ff-cta-block-heading">{heading}</h2> : null}
        {subheading ? (
          <p className="ff-cta-block-sub">{subheading}</p>
        ) : null}
        <div className="ff-cta-block-row">
          <a
            className={`ff-cta-btn ff-cta-btn-${variant} ff-cta-btn-size-${size}`}
            href={block.url}
            target={target}
            rel={rel}
          >
            {label}
          </a>
        </div>
      </div>
    </section>
  );
}
