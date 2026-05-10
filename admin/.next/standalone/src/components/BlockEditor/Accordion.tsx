'use client';

import type { AccordionBlock, AccordionLayout } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';
import RichTextEditor from './RichTextEditor';

export default function AccordionEditor({
  block,
  onChange,
  strings,
}: {
  block: AccordionBlock;
  onChange: (next: AccordionBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof AccordionBlock>(k: K, v: AccordionBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const title = useLocalizedField(block.title, (next) => set('title', next));
  const item = useLocaleHelpers();

  const update = (i: number, field: 'question' | 'answer', raw: string) => {
    const current = block.items[i][field];
    const next = item.set(current, raw);
    const copy = [...block.items];
    copy[i] = { ...copy[i], [field]: next };
    set('items', copy);
  };
  // v0.4.1 §12.3 — optional grid layout. 'list' (default) matches the
  // existing single-column stacked render; grid modes arrange items in
  // 2 or 3 columns on desktop, collapsing to a single column below 720px.
  const layout: AccordionLayout = block.layout ?? 'list';
  return (
    <div>
      <label>
        <span>{s.accordion_title}</span>
        <input
          className="input"
          value={title.value}
          onChange={(e) => title.onChange(e.target.value)}
        />
      </label>
      <label style={{ marginTop: 8, display: 'block' }}>
        <span>{s.accordion_layout}</span>
        <select
          className="input"
          value={layout}
          onChange={(e) => set('layout', e.target.value as AccordionLayout)}
        >
          <option value="list">{s.accordion_layout_list}</option>
          <option value="grid-2">{s.accordion_layout_grid2}</option>
          <option value="grid-3">{s.accordion_layout_grid3}</option>
        </select>
      </label>
      <div className="card">
        <div className="row">
          <h4 style={{ margin: 0 }}>{s.accordion_qa}</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={() => set('items', [...block.items, { question: '', answer: '' }])}>{s.common_add}</button>
        </div>
        {block.items.map((it, i) => (
          <div key={i} style={{ marginTop: 10 }}>
            <input className="input" placeholder={s.accordion_question_placeholder} value={item.get(it.question)} onChange={(e) => update(i, 'question', e.target.value)} />
            <div style={{ marginTop: 4 }}>
              <RichTextEditor
                value={item.get(it.answer)}
                onChange={(html) => update(i, 'answer', html)}
                placeholder={s.accordion_answer_placeholder}
                minHeight={80}
                strings={s}
              />
            </div>
            <button type="button" className="btn small danger" style={{ marginTop: 4 }} onClick={() => set('items', block.items.filter((_, j) => j !== i))}>{s.common_remove}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
