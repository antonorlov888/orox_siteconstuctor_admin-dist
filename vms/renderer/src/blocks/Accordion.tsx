import * as React from 'react';
import type { AccordionBlock, AccordionLayout } from '../../../../shared/blocks';
import { sanitizeRichText } from './sanitize';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: AccordionBlock }

// Static HTML <details>/<summary> — no JS required, keyboard-accessible.
//
// v0.4.1 §12.3 — optional grid layout. The items wrapper gets an
// `ff-accordion-layout-*` class so styles.ts can apply a CSS grid with
// `repeat(N, minmax(0, 1fr))`. Mobile (<=720px) always collapses to a
// single column via the same stylesheet. `layout` absent or 'list' renders
// the original stacked list unchanged.
export function Accordion({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const layout: AccordionLayout = block.layout ?? 'list';
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-accordion ff-accordion-layout-${layout} ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-accordion-inner">
        <h2>{pickLocale(block.title, lang, fallback)}</h2>
        <div className="ff-accordion-items">
          {block.items.map((it, i) => (
            <details key={i} className="ff-accordion-item">
              <summary>{pickLocale(it.question, lang, fallback)}</summary>
              {/* F-08: answer is admin-provided HTML; sanitize with DOMPurify. */}
              <div className="ff-rich-text" dangerouslySetInnerHTML={{ __html: sanitizeRichText(pickLocale(it.answer, lang, fallback)) }} />
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
