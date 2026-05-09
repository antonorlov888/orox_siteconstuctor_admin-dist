import * as React from 'react';
import type { StatsBlock } from '../../../../shared/blocks';
import { CtaSlot } from './CtaSlot';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: StatsBlock }

function formatDelta(n: number): string {
  const abs = Math.abs(n);
  // Trim trailing zeros after a max of 2dp: "+1.20" → "+1.2" but "+1" stays "+1".
  const s = abs.toFixed(2).replace(/\.?0+$/, '');
  return s;
}

/**
 * Stage 3c — Metric Tiles. Grid of 2 / 3 / 4 columns (default 3). Values are
 * free-form strings so users aren't constrained to numeric formats; optional
 * delta pill shows green (up) or red (down) with a triangle glyph.
 *
 * Stage 3d — heading and each tile's label localise; `value` stays plain by
 * design (users decide whether "$1.2B" translates).
 */
export function Stats({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const cols = block.columns ?? 3;
  const heading = pickLocale(block.heading, lang, fallback);
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-stats ff-stats-cols-${cols} ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-stats-inner">
        {heading ? <h2>{heading}</h2> : null}
        <div className="ff-stats-grid">
          {block.items.map((item, i) => {
            const hasDelta = typeof item.delta_pct === 'number' && item.delta_direction;
            return (
              <div key={i} className="ff-stats-tile">
                <div className="ff-stats-value">{item.value}</div>
                <div className="ff-stats-label">{pickLocale(item.label, lang, fallback)}</div>
                {hasDelta && (
                  <div className={`ff-stats-delta ff-stats-delta-${item.delta_direction}`}>
                    {item.delta_direction === 'up' ? '▲' : '▼'}
                    {' '}
                    {item.delta_direction === 'up' ? '+' : '-'}
                    {formatDelta(item.delta_pct as number)}%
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
