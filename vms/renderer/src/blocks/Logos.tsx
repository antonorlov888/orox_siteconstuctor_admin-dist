import * as React from 'react';
import type { LogosBlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: LogosBlock; assetUrl: (ref?: string) => string | undefined }

/**
 * Stage 3c — Logo / Trust Bar. Horizontal row of small logos, optional
 * caption under each. Grayscale by default, full-colour on hover. Each logo
 * may link out via `link_url`.
 *
 * Stage 3d — heading, alt, and caption localise.
 */
export function Logos({ block, assetUrl }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const heading = pickLocale(block.heading, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-logos ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-logos-inner">
        {heading ? <h2>{heading}</h2> : null}
        <div className="ff-logos-row">
          {block.items.map((item, i) => {
            const src = assetUrl(item.ref);
            if (!src) return null;
            const alt = pickLocale(item.alt, lang, fallback);
            const caption = pickLocale(item.caption, lang, fallback);
            const inner = (
              <>
                <img src={src} alt={alt} />
                {caption ? (
                  <span className="ff-logos-caption">{caption}</span>
                ) : null}
              </>
            );
            return (
              <div key={i} className="ff-logos-item">
                {item.link_url ? (
                  <a
                    className="ff-logos-link"
                    href={item.link_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {inner}
                  </a>
                ) : (
                  inner
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
