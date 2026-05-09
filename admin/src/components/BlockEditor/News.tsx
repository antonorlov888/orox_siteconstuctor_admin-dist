'use client';

import type { NewsBlock, NewsRow, NewsGroupBy } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';

export default function NewsEditor({
  block,
  onChange,
}: {
  block: NewsBlock;
  onChange: (next: NewsBlock) => void;
}) {
  function set<K extends keyof NewsBlock>(k: K, v: NewsBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const title = useLocalizedField(block.title, (next) => set('title', next));
  const summaryHelpers = useLocaleHelpers();

  const update = (i: number, patch: Partial<NewsRow>) => {
    const copy = [...block.rows];
    copy[i] = { ...copy[i], ...patch };
    set('rows', copy);
  };
  // v0.4.1 §12.3 — optional grouping. Persisted as-is (including 'none' so
  // re-saves don't churn the on-disk config once a value has been picked).
  const groupBy: NewsGroupBy = block.group_by ?? 'none';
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
        <span>Group items by</span>
        <select
          className="input"
          value={groupBy}
          onChange={(e) => set('group_by', e.target.value as NewsGroupBy)}
        >
          <option value="none">No grouping (flat list)</option>
          <option value="year">Year</option>
          <option value="quarter">Year · Quarter</option>
          <option value="month">Month</option>
        </select>
      </label>
      <div className="card">
        <div className="row">
          <h4 style={{ margin: 0 }}>Items</h4>
          <div className="spacer" />
          <button
            className="btn small secondary"
            type="button"
            onClick={() =>
              set('rows', [...block.rows, { date: '', summary: '', external_link: '' }])
            }
          >
            + add
          </button>
        </div>
        {block.rows.map((r, i) => (
          <div key={i} className="row" style={{ marginTop: 8 }}>
            <input className="input" style={{ width: 140 }} placeholder="YYYY-MM-DD" value={r.date} onChange={(e) => update(i, { date: e.target.value })} />
            <input
              className="input"
              style={{ flex: 2 }}
              placeholder="Summary"
              value={summaryHelpers.get(r.summary)}
              onChange={(e) => update(i, { summary: summaryHelpers.set(r.summary, e.target.value) })}
            />
            <input className="input" style={{ flex: 2 }} placeholder="https://…" value={r.external_link} onChange={(e) => update(i, { external_link: e.target.value })} />
            <button type="button" className="btn small danger" onClick={() => set('rows', block.rows.filter((_, j) => j !== i))}>remove</button>
          </div>
        ))}
      </div>
    </div>
  );
}
