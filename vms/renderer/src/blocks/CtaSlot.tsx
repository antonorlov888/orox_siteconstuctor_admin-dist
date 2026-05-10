import * as React from 'react';
import type { CtaSlot as CtaSlotData } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

/**
 * Stage 3c — the optional CTA button that lives below a hero / text section /
 * stats / team block. Styled via `.ff-cta-slot` + a style modifier class so
 * the site-level theme (primary / secondary colours) drives the look.
 *
 * Distinct from the standalone `CtaBlock` which renders a full centered
 * button row as its own section.
 *
 * Stage 3d — label is localisable.
 */
export function CtaSlot({ slot }: { slot: CtaSlotData }): React.ReactElement | null {
  const { lang, fallback } = useI18n();
  if (!slot || !slot.url) return null;
  const label = pickLocale(slot.label, lang, fallback);
  if (!label) return null;
  const style = slot.style ?? 'primary';
  return (
    <div className="ff-cta-slot">
      <a
        className={`ff-cta-btn ff-cta-btn-${style}`}
        href={slot.url}
        rel="noopener noreferrer"
      >
        {label}
      </a>
    </div>
  );
}
