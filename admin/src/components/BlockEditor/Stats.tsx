'use client';

import type { StatsBlock, StatsItem } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import CtaSlotEditor from './CtaSlotEditor';

/**
 * Stage 3c — Metric Tiles editor. Values are free-form strings so users
 * aren't constrained to numeric formats ("$1.2B", "+8.3%", "150+" all
 * render the same way). Delta is an optional numeric percentage with a
 * direction toggle that drives colour (up = green, down = red).
 *
 * Stage 3d — heading + each tile's label localise; `value` stays a plain
 * string (users decide whether "$1.2B" translates; numbers rarely do).
 */
export default function StatsEditor({
  block,
  onChange,
}: {
  block: StatsBlock;
  onChange: (next: StatsBlock) => void;
}) {
  function set<K extends keyof StatsBlock>(k: K, v: StatsBlock[K]) {
    onChange({ ...block, [k]: v });
  }

  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  const label = useLocaleHelpers();

  function updateItem(index: number, patch: Partial<StatsItem>): void {
    const next = block.items.map((it, i) => (i === index ? { ...it, ...patch } : it));
    set('items', next);
  }

  function addItem(): void {
    set('items', [...block.items, { value: '', label: '' }]);
  }

  function removeItem(index: number): void {
    set('items', block.items.filter((_, i) => i !== index));
  }

  return (
    <div>
      <div className="row">
        <label style={{ flex: 2 }}>
          <span>Heading (optional)</span>
          <input
            className="input"
            value={heading.value}
            onChange={(e) => heading.onChange(e.target.value)}
            placeholder="By the numbers"
          />
        </label>
        <label style={{ flex: 1, minWidth: 120 }}>
          <span>Columns</span>
          <select
            className="input"
            value={String(block.columns ?? 3)}
            onChange={(e) => set('columns', Number(e.target.value) as 2 | 3 | 4)}
          >
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="4">4</option>
          </select>
        </label>
      </div>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>Tiles</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={addItem}>
            + add tile
          </button>
        </div>
        {block.items.length === 0 && (
          <p className="dim small" style={{ marginTop: 8 }}>
            No tiles yet. Add one with the button above.
          </p>
        )}
        {block.items.map((item, i) => (
          <div key={i} className="card" style={{ marginTop: 8 }}>
            <div className="row">
              <label style={{ flex: 1 }}>
                <span>Value</span>
                <input
                  className="input"
                  value={item.value}
                  onChange={(e) => updateItem(i, { value: e.target.value })}
                  placeholder="$1.2B"
                />
              </label>
              <label style={{ flex: 2 }}>
                <span>Label</span>
                <input
                  className="input"
                  value={label.get(item.label)}
                  onChange={(e) => updateItem(i, { label: label.set(item.label, e.target.value) })}
                  placeholder="Assets under management"
                />
              </label>
            </div>
            <div className="row">
              <label style={{ flex: 1, minWidth: 120 }}>
                <span>Delta % (optional)</span>
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  value={item.delta_pct ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    updateItem(i, {
                      delta_pct: raw === '' ? undefined : Number(raw),
                    });
                  }}
                  placeholder="2.3"
                />
              </label>
              <label style={{ flex: 1, minWidth: 120 }}>
                <span>Delta direction</span>
                <select
                  className="input"
                  value={item.delta_direction ?? ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateItem(i, {
                      delta_direction: v === '' ? undefined : (v as 'up' | 'down'),
                    });
                  }}
                >
                  <option value="">— none —</option>
                  <option value="up">↑ up (green)</option>
                  <option value="down">↓ down (red)</option>
                </select>
              </label>
              <div style={{ alignSelf: 'flex-end' }}>
                <button
                  type="button"
                  className="btn small danger"
                  onClick={() => removeItem(i)}
                >
                  remove
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <CtaSlotEditor
        value={block.cta_slot}
        onChange={(next) => set('cta_slot', next)}
      />
    </div>
  );
}
