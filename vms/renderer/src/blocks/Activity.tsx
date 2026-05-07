import * as React from 'react';
import type { ActivityBlock } from '../../../../shared/blocks';
import { sanitizeRichText } from './sanitize';
import { CtaSlot } from './CtaSlot';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: ActivityBlock; assetUrl: (ref?: string) => string | undefined }

/**
 * Stage 3c — Text Section. Activity kept its schema `type` for back-compat,
 * but now carries:
 *   - variant: 'normal' | 'quote' | 'disclaimer' | 'callout'
 *   - layout:  'prose' | 'image-left' | 'image-right'
 *   - image_ref for image-* layouts
 *   - cta_slot (optional CTA button)
 *
 * Stage 3d — all text fields (heading, rich_text, each bullet) are
 * LocalizedText. Single-string configs keep rendering identically.
 */
export function Activity({ block, assetUrl }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const variant = block.variant ?? 'normal';
  const layout = block.layout ?? 'prose';
  const img = layout === 'prose' ? undefined : assetUrl(block.image_ref);
  const heading = pickLocale(block.heading, lang, fallback);
  const richText = pickLocale(block.rich_text, lang, fallback);

  const body = (
    <>
      {heading ? <h2>{heading}</h2> : null}
      {variant === 'disclaimer' && (
        <div className="ff-activity-disclaimer-label">DISCLAIMER</div>
      )}
      {/* F-08: rich_text is admin-provided HTML; sanitize with DOMPurify. */}
      <div className="ff-rich-text" dangerouslySetInnerHTML={{ __html: sanitizeRichText(richText) }} />
      {block.bullets && block.bullets.length ? (
        <ul className="ff-activity-bullets">
          {block.bullets.map((b, i) => <li key={i}>{pickLocale(b, lang, fallback)}</li>)}
        </ul>
      ) : null}
      {block.cta_slot ? <CtaSlot slot={block.cta_slot} /> : null}
    </>
  );

  const classes = [
    'ff-block',
    'ff-activity',
    `ff-activity-variant-${variant}`,
    `ff-activity-layout-${layout}`,
    `ff-pad-${block.style.padding}`,
  ].join(' ');

  return (
    <section
      id={block.anchor_id}
      className={classes}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      {layout === 'prose' || !img ? (
        <div className="ff-activity-inner">{body}</div>
      ) : (
        <div className="ff-activity-inner ff-activity-row">
          <div className="ff-activity-text">{body}</div>
          <div className="ff-activity-image">
            <img src={img} alt={heading || ''} />
          </div>
        </div>
      )}
    </section>
  );
}
