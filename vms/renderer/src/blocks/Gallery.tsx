import * as React from 'react';
import type { GalleryBlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: GalleryBlock; assetUrl: (ref?: string) => string | undefined }

/**
 * Stage 3c — Image Gallery. Layout modes:
 *   - 'single'  — one large image
 *   - 'grid-2' / 'grid-3' / 'grid-4' — N-column responsive grid
 *
 * Lightbox uses the CSS `:target` anchor trick — no JS dependency. Clicking a
 * thumbnail navigates to `#ff-gallery-<blockId>-<i>`; the lightbox overlay
 * for that anchor becomes visible; clicking the backdrop (which links to
 * `#top`) closes it. This means no external JS bundle, which fits the
 * renderer's static-HTML design.
 *
 * Stage 3d — heading, alt text, and caption localise.
 */
export function Gallery({ block, assetUrl }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const layout = block.layout ?? 'grid-3';
  const heading = pickLocale(block.heading, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-gallery ff-gallery-${layout} ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-gallery-inner">
        {heading ? <h2>{heading}</h2> : null}
        <div className="ff-gallery-grid">
          {block.items.map((item, i) => {
            const src = assetUrl(item.ref);
            if (!src) return null;
            const lightboxId = `ff-gallery-${block.id}-${i}`;
            const alt = pickLocale(item.alt, lang, fallback);
            const caption = pickLocale(item.caption, lang, fallback);
            return (
              <figure key={i} className="ff-gallery-item">
                <a href={`#${lightboxId}`} className="ff-gallery-thumb-link">
                  <img src={src} alt={alt} loading="lazy" />
                </a>
                {caption ? (
                  <figcaption className="ff-gallery-caption">{caption}</figcaption>
                ) : null}
                {/* Lightbox target — invisible until `:target`. The backdrop's
                    close link points back to #top so the URL is restored. */}
                <div className="ff-gallery-lightbox" id={lightboxId}>
                  <a className="ff-gallery-lightbox-backdrop" href="#top" aria-label="Close image" />
                  <div className="ff-gallery-lightbox-body">
                    <img src={src} alt={alt} />
                    {caption ? (
                      <div className="ff-gallery-lightbox-caption">{caption}</div>
                    ) : null}
                    <a className="ff-gallery-lightbox-close" href="#top" aria-label="Close">×</a>
                  </div>
                </div>
              </figure>
            );
          })}
        </div>
      </div>
    </section>
  );
}
