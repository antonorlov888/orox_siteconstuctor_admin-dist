'use client';

import type { AccordionBlock, AccordionLayout } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import RichTextEditor from './RichTextEditor';

export default function AccordionEditor({
  block,
  onChange,
}: {
  block: AccordionBlock;
  onChange: (next: AccordionBlock) => void;
}) {
  function set<K extends keyof AccordionBlock>(k: K, v: AccordionBlock[K]) {
    onChange({ ...block, [k]: v });
  }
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
        <span>Title</span>
        <input
          className="input"
          value={title.value}
          onChange={(e) => title.onChange(e.target.value)}
        />
      </label>
      <label style={{ marginTop: 8, display: 'block' }}>
        <span>Layout</span>
        <select
          className="input"
          value={layout}
          onChange={(e) => set('layout', e.target.value as AccordionLayout)}
        >
          <option value="list">Single column (list)</option>
          <option value="grid-2">2 columns</option>
          <option value="grid-3">3 columns</option>
        </select>
      </label>
      <div className="card">
        <div className="row">
          <h4 style={{ margin: 0 }}>Q & A</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={() => set('items', [...block.items, { question: '', answer: '' }])}>+ add</button>
        </div>
        {block.items.map((it, i) => (
          <div key={i} style={{ marginTop: 10 }}>
            <input className="input" placeholder="Question" value={item.get(it.question)} onChange={(e) => update(i, 'question', e.target.value)} />
            <div style={{ marginTop: 4 }}>
              <RichTextEditor
                value={item.get(it.answer)}
                onChange={(html) => update(i, 'answer', html)}
                placeholder="Answer"
                minHeight={80}
              />
            </div>
            <button type="button" className="btn small danger" style={{ marginTop: 4 }} onClick={() => set('items', block.items.filter((_, j) => j !== i))}>remove</button>
          </div>
        ))}
      </div>
    </div>
  );
}
