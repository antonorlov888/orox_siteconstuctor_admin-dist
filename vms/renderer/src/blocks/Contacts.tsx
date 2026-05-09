import * as React from 'react';
import type { ContactsBlock } from '../../../../shared/blocks';
import { sanitizeMapEmbed } from './sanitize';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: ContactsBlock }

export function Contacts({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const address = pickLocale(block.address, lang, fallback);
  const hours = pickLocale(block.hours, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-contacts ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-contacts-inner">
        <h2>Contacts</h2>
        <dl className="ff-contacts-list">
          {address ? (<><dt>Address</dt><dd>{address}</dd></>) : null}
          {block.phone ? (<><dt>Phone</dt><dd><a href={`tel:${block.phone}`}>{block.phone}</a></dd></>) : null}
          {block.email ? (<><dt>Email</dt><dd><a href={`mailto:${block.email}`}>{block.email}</a></dd></>) : null}
          {hours ? (<><dt>Hours</dt><dd>{hours}</dd></>) : null}
        </dl>
        {block.map_embed ? (() => {
          // F-08: map_embed is accepted only if its iframe src matches the
          // Google/Yandex/OSM allowlist. Anything else renders empty.
          const safe = sanitizeMapEmbed(block.map_embed);
          return safe ? (
            <div className="ff-contacts-map" dangerouslySetInnerHTML={{ __html: safe }} />
          ) : null;
        })() : null}
      </div>
    </section>
  );
}
