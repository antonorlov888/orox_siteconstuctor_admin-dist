'use client';

import type {
  ScheduleBlock,
  ScheduleItem,
  ScheduleRecurrence,
  ScheduleDisplay,
} from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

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
  strings,
}: {
  block: ScheduleBlock;
  onChange: (next: ScheduleBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof ScheduleBlock>(k: K, v: ScheduleBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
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
          <span>{s.schedule_heading}</span>
          <input
            className="input"
            value={heading.value}
            onChange={(e) => heading.onChange(e.target.value)}
            placeholder={s.schedule_heading_placeholder}
          />
        </label>
        <label style={{ flex: 1, minWidth: 140 }}>
          <span>{s.schedule_display}</span>
          <select
            className="input"
            value={block.display ?? 'list'}
            onChange={(e) => set('display', e.target.value as ScheduleDisplay)}
          >
            <option value="countdown">{s.schedule_display_countdown}</option>
            <option value="calendar">{s.schedule_display_calendar}</option>
            <option value="list">{s.schedule_display_list}</option>
            <option value="all">{s.schedule_display_all}</option>
          </select>
        </label>
      </div>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>{s.schedule_events}</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={addItem}>
            {s.schedule_add_event}
          </button>
        </div>
        {block.items.length === 0 && (
          <p className="dim small" style={{ marginTop: 8 }}>
            {s.schedule_empty}
          </p>
        )}
        {block.items.map((item, i) => (
          <div key={i} className="card" style={{ marginTop: 8 }}>
            <div className="row">
              <label style={{ flex: 2 }}>
                <span>{s.schedule_name}</span>
                <input
                  className="input"
                  value={field.get(item.name)}
                  onChange={(e) => updateItem(i, { name: field.set(item.name, e.target.value) })}
                  placeholder={s.schedule_name_placeholder}
                />
              </label>
              <label style={{ flex: 2 }}>
                <span>{s.schedule_datetime}</span>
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
                <span>{s.schedule_repeats}</span>
                <select
                  className="input"
                  value={item.recurrence ?? 'none'}
                  onChange={(e) =>
                    updateItem(i, { recurrence: e.target.value as ScheduleRecurrence })
                  }
                >
                  <option value="none">{s.schedule_repeat_none}</option>
                  <option value="daily">{s.schedule_repeat_daily}</option>
                  <option value="weekly">{s.schedule_repeat_weekly}</option>
                  <option value="monthly">{s.schedule_repeat_monthly}</option>
                  <option value="monthly_first_day">{s.schedule_repeat_monthly_first}</option>
                  <option value="monthly_last_day">{s.schedule_repeat_monthly_last}</option>
                  <option value="monthly_last_business_day">{s.schedule_repeat_monthly_last_business}</option>
                  <option value="quarterly">{s.schedule_repeat_quarterly}</option>
                  <option value="yearly">{s.schedule_repeat_yearly}</option>
                </select>
              </label>
            </div>
            <label style={{ display: 'block', marginTop: 6 }}>
              <span>{s.schedule_offset_days}</span>
              <input
                className="input"
                type="number"
                min={-28}
                max={28}
                value={item.offset_days ?? ''}
                placeholder={s.schedule_offset_days_placeholder}
                onChange={(e) => {
                  const v = e.target.value.trim();
                  const n = v === '' ? undefined : Number(v);
                  updateItem(i, { offset_days: Number.isFinite(n) ? n : undefined });
                }}
              />
              <span className="small dim">{s.schedule_offset_days_hint}</span>
            </label>
            <label>
              <span>{s.schedule_description}</span>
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
                <span>{s.schedule_link}</span>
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
                  {s.common_remove}
                </button>
              </div>
            </div>
            <p className="dim small" style={{ marginTop: 4 }}>
              {s.schedule_iso_label} <code className="mono">{item.datetime || '—'}</code>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
