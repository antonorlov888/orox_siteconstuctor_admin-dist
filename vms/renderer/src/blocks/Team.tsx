import * as React from 'react';
import type { TeamBlock } from '../../../../shared/blocks';
import { CtaSlot } from './CtaSlot';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: TeamBlock; assetUrl: (ref?: string) => string | undefined }

/**
 * Stage 3c — People Grid. Responsive grid of cards (default 3 columns). Each
 * card: circular photo, name, title, short bio, optional email + LinkedIn
 * chips. Everything is static HTML — no JS needed.
 *
 * Stage 3d — heading, name, title, and bio localise.
 */
export function Team({ block, assetUrl }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const cols = block.columns ?? 3;
  const heading = pickLocale(block.heading, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-team ff-team-cols-${cols} ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-team-inner">
        {heading ? <h2>{heading}</h2> : null}
        <div className="ff-team-grid">
          {block.items.map((m, i) => {
            const photo = assetUrl(m.photo_ref);
            const name = pickLocale(m.name, lang, fallback);
            const title = pickLocale(m.title, lang, fallback);
            const bio = pickLocale(m.bio, lang, fallback);
            return (
              <div key={i} className="ff-team-card">
                <div className="ff-team-photo">
                  {photo ? (
                    <img src={photo} alt={name} />
                  ) : (
                    <div className="ff-team-photo-placeholder" aria-hidden="true">
                      {(name || '?').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="ff-team-name">{name}</div>
                <div className="ff-team-title">{title}</div>
                {bio ? <p className="ff-team-bio">{bio}</p> : null}
                {(m.linkedin_url || m.email) && (
                  <div className="ff-team-links">
                    {m.linkedin_url ? (
                      <a
                        className="ff-team-chip"
                        href={m.linkedin_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`${name} on LinkedIn`}
                      >
                        in
                      </a>
                    ) : null}
                    {m.email ? (
                      <a
                        className="ff-team-chip"
                        href={`mailto:${m.email}`}
                        title={`Email ${name}`}
                      >
                        ✉
                      </a>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {block.cta_slot ? <CtaSlot slot={block.cta_slot} /> : null}
      </div>
    </section>
  );
}
