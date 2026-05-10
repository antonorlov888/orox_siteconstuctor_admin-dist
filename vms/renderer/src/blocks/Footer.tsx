import * as React from 'react';
import type { FooterBlock } from '../../../../shared/blocks';
import { sanitizeRichText } from './sanitize';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: FooterBlock }

export function Footer({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  return (
    <footer
      id={block.anchor_id}
      className={`ff-block ff-footer ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-footer-inner">
        {[block.col1, block.col2, block.col3].map((c, i) => (
          <div key={i} className="ff-footer-col">
            <h3>{pickLocale(c.heading, lang, fallback)}</h3>
            {/* F-08: rich_text is admin-provided HTML; sanitize with DOMPurify. */}
            <div className="ff-rich-text" dangerouslySetInnerHTML={{ __html: sanitizeRichText(pickLocale(c.rich_text, lang, fallback)) }} />
          </div>
        ))}
      </div>
    </footer>
  );
}
