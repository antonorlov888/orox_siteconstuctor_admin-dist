import * as React from 'react';
import type { TextImageBlock } from '../../../../shared/blocks';
import { sanitizeRichText } from './sanitize';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: TextImageBlock; assetUrl: (ref?: string) => string | undefined }

export function TextImage({ block, assetUrl }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const img = assetUrl(block.image_ref);
  const heading = pickLocale(block.heading, lang, fallback);
  const richText = pickLocale(block.rich_text, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-text-image ff-layout-${block.layout} ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-text-image-inner">
        <div className="ff-text-image-text">
          <h2>{heading}</h2>
          {/* F-08: rich_text is admin-provided HTML; sanitize with DOMPurify. */}
          <div className="ff-rich-text" dangerouslySetInnerHTML={{ __html: sanitizeRichText(richText) }} />
        </div>
        {img ? (
          <div className="ff-text-image-image">
            <img src={img} alt={heading} />
          </div>
        ) : null}
      </div>
    </section>
  );
}
