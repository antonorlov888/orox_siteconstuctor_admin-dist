import * as React from 'react';
import type { TableBlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: TableBlock }

export function Table({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-table ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-table-inner">
        <h2>{pickLocale(block.title, lang, fallback)}</h2>
        <table className="ff-table-el">
          <thead>
            <tr>
              {block.columns.map((c, i) => <th key={i} scope="col">{pickLocale(c.label, lang, fallback)}</th>)}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, ri) => (
              <tr key={ri}>
                {block.columns.map((c, ci) => <td key={ci}>{pickLocale(row[c.key], lang, fallback)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
