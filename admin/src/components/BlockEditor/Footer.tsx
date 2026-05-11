'use client';

import type { FooterBlock } from '@/types/blocks';
import { useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

export default function FooterEditor({
  block,
  onChange,
  strings,
}: {
  block: FooterBlock;
  onChange: (next: FooterBlock) => void;
  strings: BlockEditorStrings;
}) {
  const loc = useLocaleHelpers();
  const s = strings;

  function setCol(
    col: 'col1' | 'col2' | 'col3',
    field: 'heading' | 'rich_text',
    raw: string
  ) {
    const current = block[col][field];
    const next = loc.set(current, raw);
    onChange({ ...block, [col]: { ...block[col], [field]: next } });
  }
  return (
    <div className="row" style={{ alignItems: 'stretch' }}>
      {(['col1', 'col2', 'col3'] as const).map((c) => (
        <div key={c} style={{ flex: 1 }}>
          <label>
            <span>{s.footer_col_heading.replace('{col}', c)}</span>
            <input
              className="input"
              value={loc.get(block[c].heading)}
              onChange={(e) => setCol(c, 'heading', e.target.value)}
            />
          </label>
          <label>
            <span>{s.footer_col_rich_text.replace('{col}', c)}</span>
            <textarea
              className="textarea"
              value={loc.get(block[c].rich_text)}
              onChange={(e) => setCol(c, 'rich_text', e.target.value)}
            />
          </label>
        </div>
      ))}
    </div>
  );
}
