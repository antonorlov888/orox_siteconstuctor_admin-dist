import * as React from 'react';
import type { NewsBlock, NewsRow, NewsGroupBy } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: NewsBlock }

// v0.4.1 §12.3 — optional grouping by year / quarter / month.
// When `group_by` is absent or 'none', the renderer emits the original flat
// list (unchanged from pre-0.4.1 output). When set, items are sorted by
// `date` descending and bucketed into labelled groups. Rows that lack a
// parseable date fall into a final "Undated" bucket so nothing is dropped.

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Parse a YYYY-MM-DD prefix. Returns null when the date is missing or
 *  malformed — the renderer surfaces those rows in a trailing "Undated"
 *  bucket rather than dropping them. */
function parseDate(raw: string): { year: number; month: number } | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(raw.trim());
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function groupLabelFor(mode: NewsGroupBy, parsed: { year: number; month: number } | null): string {
  if (!parsed) return 'Undated';
  switch (mode) {
    case 'year':    return String(parsed.year);
    case 'quarter': return `${parsed.year} · Q${Math.floor((parsed.month - 1) / 3) + 1}`;
    case 'month':   return `${MONTHS[parsed.month - 1]} ${parsed.year}`;
    default:        return '';
  }
}

/** Sort key so newer groups appear first and the "Undated" bucket sinks to
 *  the bottom. We bucket by the coarsest period the mode cares about so
 *  intra-group ordering is left to the row sort itself. */
function groupSortKey(mode: NewsGroupBy, parsed: { year: number; month: number } | null): number {
  if (!parsed) return -Infinity;
  switch (mode) {
    case 'year':    return parsed.year * 100;
    case 'quarter': return parsed.year * 100 + Math.floor((parsed.month - 1) / 3);
    case 'month':   return parsed.year * 100 + (parsed.month - 1);
    default:        return 0;
  }
}

export function News({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const groupBy: NewsGroupBy = block.group_by ?? 'none';

  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-news ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-news-inner">
        <h2>{pickLocale(block.title, lang, fallback)}</h2>
        {groupBy === 'none' ? (
          <ul className="ff-news-list">
            {block.rows.map((r, i) => renderRow(r, i, lang, fallback))}
          </ul>
        ) : (
          renderGrouped(block.rows, groupBy, lang, fallback)
        )}
      </div>
    </section>
  );
}

function renderRow(r: NewsRow, i: number, lang: string, fallback: string): React.ReactElement {
  return (
    <li key={i} className="ff-news-row">
      <span className="ff-news-date">{r.date}</span>
      <a className="ff-news-link" href={r.external_link} target="_blank" rel="noopener noreferrer">
        {pickLocale(r.summary, lang, fallback)}
      </a>
    </li>
  );
}

function renderGrouped(
  rows: NewsRow[],
  mode: NewsGroupBy,
  lang: string,
  fallback: string,
): React.ReactElement {
  // Sort items by date descending first so each bucket already has the
  // newest item on top. Undated rows end up at the tail thanks to the
  // empty-string-less-than-date comparison.
  const sorted = [...rows].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  interface Bucket { label: string; key: number; rows: NewsRow[] }
  const buckets = new Map<string, Bucket>();
  for (const r of sorted) {
    const parsed = parseDate(r.date);
    const label = groupLabelFor(mode, parsed);
    const key = groupSortKey(mode, parsed);
    const existing = buckets.get(label);
    if (existing) existing.rows.push(r);
    else buckets.set(label, { label, key, rows: [r] });
  }
  const ordered = [...buckets.values()].sort((a, b) => b.key - a.key);

  return (
    <div className="ff-news-groups">
      {ordered.map((g, gi) => (
        <div key={gi} className="ff-news-group">
          <h3 className="ff-news-group-label">{g.label}</h3>
          <ul className="ff-news-list">
            {g.rows.map((r, i) => renderRow(r, i, lang, fallback))}
          </ul>
        </div>
      ))}
    </div>
  );
}
