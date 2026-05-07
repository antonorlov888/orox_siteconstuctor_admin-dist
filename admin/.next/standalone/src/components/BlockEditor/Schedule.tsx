'use client';

import type {
  ScheduleBlock,
  ScheduleItem,
  ScheduleRecurrence,
  ScheduleDisplay,
} from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';

/**
 * Stage 3c — Event Schedule / Countdown editor.
 *
 * Datetime field uses `<input type="datetime-local">` for a friendly
 * native picker, but stores ISO 8601 UTC on disk so recurrence math is
 * stable across viewer timezones. The renderer re-localises to the
 * visitor's timezone on display.
 *
 * Recurrence is simple (none / daily / weekly / monthly / quarterly /
 * yearly). Past dates with recurrence roll forward deterministically
 * on the renderer side.
 *
 * Display mode controls what shows up: countdown-only / calendar /
 * list / all.
 *
 * Stage 3d — heading, name, description localise.
 */

function isoToLocalInput(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  // datetime-local wants "YYYY-MM-DDTHH:mm[:ss]" in the user's local time.
  // Slice off the ":00.000Z" and shift via offset.
  const tzOffsetMs = d.getTimezoneOffset() * 60_000;
  const local = new Date(d.getTime() - tzOffsetMs);
  return local.toISOString().slice(0, 19); // drop ".000Z"
}

function localInputToIso(local: string): string {
  if (!local) return '';
  // Browser gives us a local-time string; reinterpret as local and
  // convert back to UTC ISO.
  const d = new Date(local);
  if (isNaN(d.getTime())) return '';
  return d.toISOString();
}

export default function ScheduleEditor({
  block,
  onChange,
}: {
  block: ScheduleBlock;
  onChange: (next: ScheduleBlock) => void;
}) {
  function set<K extends keyof ScheduleBlock>(k: K, v: ScheduleBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  const field = useLocaleHelpers();

  function updateItem(i: number, patch: Partial<ScheduleItem>): void {
    set('items', block.items.map((it, j) => (i === j ? { ...it, ...patch } : it)));
  }
  function addItem(): void {
    set('items', [
      ...block.items,
      { name: '', datetime: new Date().toISOString(), recurrence: 'none' },
    ]);
  }
  function removeItem(i: number): void {
    set('items', block.items.filter((_, j) => j !== i));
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
            placeholder="Upcoming events"
          />
        </label>
        <label style={{ flex: 1, minWidth: 140 }}>
          <span>Display mode</span>
          <select
            className="input"
            value={block.display ?? 'list'}
            onChange={(e) => set('display', e.target.value as ScheduleDisplay)}
          >
            <option value="countdown">Countdown only</option>
            <option value="calendar">Calendar grid</option>
            <option value="list">List</option>
            <option value="all">Countdown + list</option>
          </select>
        </label>
      </div>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>Events</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={addItem}>
            + add event
          </button>
        </div>
        {block.items.length === 0 && (
          <p className="dim small" style={{ marginTop: 8 }}>
            No events yet. Add one with the button above.
          </p>
        )}
        {block.items.map((item, i) => (
          <div key={i} className="card" style={{ marginTop: 8 }}>
            <div className="row">
              <label style={{ flex: 2 }}>
                <span>Name</span>
                <input
                  className="input"
                  value={field.get(item.name)}
                  onChange={(e) => updateItem(i, { name: field.set(item.name, e.target.value) })}
                  placeholder="Bond fix"
                />
              </label>
              <label style={{ flex: 2 }}>
                <span>Date / time (your local tz)</span>
                <input
                  className="input"
                  type="datetime-local"
                  step="1"
                  value={isoToLocalInput(item.datetime)}
                  onChange={(e) => {
                    const iso = localInputToIso(e.target.value);
                    if (iso) updateItem(i, { datetime: iso });
                  }}
                />
              </label>
              <label style={{ flex: 1, minWidth: 200 }}>
                <span>Repeats</span>
                <select
                  className="input"
                  value={item.recurrence ?? 'none'}
                  onChange={(e) =>
                    updateItem(i, { recurrence: e.target.value as ScheduleRecurrence })
                  }
                >
                  <option value="none">None (one-off)</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly (same day)</option>
                  <option value="monthly_first_day">Monthly · 1st of month</option>
                  <option value="monthly_last_day">Monthly · last day of month</option>
                  <option value="monthly_last_business_day">Monthly · last business day</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </label>
            </div>
            <label style={{ display: 'block', marginTop: 6 }}>
              <span>Day offset (optional)</span>
              <input
                className="input"
                type="number"
                min={-28}
                max={28}
                value={item.offset_days ?? ''}
                placeholder="e.g. -3 = three days before the recurrence date"
                onChange={(e) => {
                  const v = e.target.value.trim();
                  const n = v === '' ? undefined : Number(v);
                  updateItem(i, { offset_days: Number.isFinite(n) ? n : undefined });
                }}
              />
              <span className="small dim">Negative = earlier, positive = later. Combines with the repeat rule (e.g. &quot;Monthly · last business day&quot; + &quot;-5&quot; = 5 days before last business day).</span>
            </label>
            <label>
              <span>Description (optional)</span>
              <textarea
                className="input"
                rows={2}
                value={field.get(item.description)}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === '' && typeof item.description !== 'object') {
                    updateItem(i, { description: undefined });
                  } else {
                    updateItem(i, { description: field.set(item.description, raw) });
                  }
                }}
              />
            </label>
            <div className="row">
              <label style={{ flex: 2 }}>
                <span>Link (optional)</span>
                <input
                  className="input"
                  value={item.link_url ?? ''}
                  onChange={(e) => updateItem(i, { link_url: e.target.value || undefined })}
                  placeholder="https://…"
                />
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
            <p className="dim small" style={{ marginTop: 4 }}>
              Stored as ISO 8601 UTC: <code className="mono">{item.datetime || '—'}</code>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
