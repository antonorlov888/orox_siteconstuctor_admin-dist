import * as React from 'react';
import type { ScheduleBlock, ScheduleItem, ScheduleRecurrence } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: ScheduleBlock }

/**
 * Stage 3c — Event Schedule / Countdown.
 *
 * Modes:
 *   - 'countdown' — finds the next-upcoming event (factoring recurrence),
 *     renders a live-ticking "14d 23h 59m 47s" tile. Uses setInterval
 *     (1 Hz) via a tiny inline `<script>`. No external JS bundle required.
 *   - 'calendar' — simple month grid with event dots on the days that have
 *     at least one upcoming instance in the rendered month.
 *   - 'list'     — chronological list of the next 5 upcoming instances.
 *   - 'all'      — countdown tile on top + list below.
 *
 * Recurrence is simple (not full iCal RRULE):
 *   none / daily / weekly / monthly / quarterly / yearly
 * A past `datetime` with recurrence rolls forward deterministically to the
 * next instance after `now`. This is computed once per render for the
 * calendar/list views, and the countdown script recomputes every tick so
 * a long-running page still advances past a recurrence boundary.
 *
 * All timestamps in the config are ISO 8601 UTC. Client JS converts to the
 * visitor's local timezone when displaying the list / calendar labels;
 * countdown is duration-only, so timezone doesn't matter.
 */

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Advance a date forward by one recurrence step. Returns a NEW Date; does not
 * mutate. For monthly+ we step via setUTCMonth/setUTCFullYear to get calendar-
 * correct increments (Feb 29 → Feb 28 / Mar 1 behaviour).
 */
/** Returns a Date pointing at the last calendar day of the given year+month
 *  (UTC). Month arg is 0-indexed Jan=0. Preserves the hour/minute/second of
 *  `origin` so a 09:00 UTC start stays 09:00 UTC on the rolled date. */
function lastDayOfMonth(year: number, month: number, origin: Date): Date {
  // Day 0 of next month = last day of this month.
  const d = new Date(Date.UTC(year, month + 1, 0, origin.getUTCHours(), origin.getUTCMinutes(), origin.getUTCSeconds()));
  return d;
}

/** Walks back from last-day-of-month until Mon-Fri (getUTCDay 1..5). */
function lastBusinessDayOfMonth(year: number, month: number, origin: Date): Date {
  let d = lastDayOfMonth(year, month, origin);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return d;
}

function step(date: Date, r: ScheduleRecurrence): Date {
  const d = new Date(date.getTime());
  switch (r) {
    case 'daily':
      d.setUTCDate(d.getUTCDate() + 1);
      break;
    case 'weekly':
      d.setUTCDate(d.getUTCDate() + 7);
      break;
    case 'monthly':
      d.setUTCMonth(d.getUTCMonth() + 1);
      break;
    case 'monthly_first_day':
      return new Date(Date.UTC(
        d.getUTCFullYear(),
        d.getUTCMonth() + 1,
        1,
        d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(),
      ));
    case 'monthly_last_day':
      return lastDayOfMonth(d.getUTCFullYear(), d.getUTCMonth() + 1, d);
    case 'monthly_last_business_day':
      return lastBusinessDayOfMonth(d.getUTCFullYear(), d.getUTCMonth() + 1, d);
    case 'quarterly':
      d.setUTCMonth(d.getUTCMonth() + 3);
      break;
    case 'yearly':
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      break;
    case 'none':
    default:
      break;
  }
  return d;
}

/**
 * Given an event definition and a reference time `now`, return the first
 * instance at-or-after `now`. Non-recurring past events return null.
 * Recurring past events roll forward by the recurrence step until after now.
 * Hard-capped at 10_000 steps to avoid infinite loops from a pathological
 * config (e.g. someone typing "1970-01-01" with daily recurrence).
 */
export function nextInstance(item: ScheduleItem, now: Date): Date | null {
  const dt = new Date(item.datetime);
  if (isNaN(dt.getTime())) return null;
  const rec = item.recurrence ?? 'none';
  const offset = Number.isFinite(item.offset_days) ? (item.offset_days as number) : 0;

  function withOffset(d: Date): Date {
    if (offset === 0) return d;
    const out = new Date(d.getTime());
    out.setUTCDate(out.getUTCDate() + offset);
    return out;
  }

  if (rec === 'none') {
    const once = withOffset(dt);
    return once.getTime() >= now.getTime() ? once : null;
  }

  // For recurring events we step the BASE date (without offset) until the
  // OFFSET-ADJUSTED instance is in the future. That way "monthly_last_day
  // offset -3" correctly produces "3 days before the end of each month",
  // rolling to the next month once this month's shifted date has passed.
  let base = dt;
  for (let i = 0; i < 10_000; i++) {
    const adjusted = withOffset(base);
    if (adjusted.getTime() >= now.getTime()) return adjusted;
    base = step(base, rec);
  }
  return null;
}

/**
 * Compact "14d 23h 59m 47s" formatter. Drops leading units that are zero —
 * so 0d 0h 5m 12s becomes "5m 12s".
 */
function formatDuration(ms: number): string {
  if (ms <= 0) return '0s';
  const d = Math.floor(ms / MS_PER_DAY);
  const h = Math.floor((ms % MS_PER_DAY) / MS_PER_HOUR);
  const m = Math.floor((ms % MS_PER_HOUR) / MS_PER_MINUTE);
  const s = Math.floor((ms % MS_PER_MINUTE) / MS_PER_SECOND);
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (d > 0 || h > 0) parts.push(`${h}h`);
  if (d > 0 || h > 0 || m > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(' ');
}

/**
 * Render-time helper: collect the next N upcoming instances across all items
 * (independent of each item's recurrence), sorted ascending by datetime.
 */
function upcomingN(items: ScheduleItem[], n: number, now: Date): Array<{ item: ScheduleItem; at: Date }> {
  const out: Array<{ item: ScheduleItem; at: Date }> = [];
  for (const it of items) {
    const at = nextInstance(it, now);
    if (at) out.push({ item: it, at });
  }
  out.sort((a, b) => a.at.getTime() - b.at.getTime());
  return out.slice(0, n);
}

function pickCountdownTarget(items: ScheduleItem[], now: Date): { item: ScheduleItem; at: Date } | null {
  const u = upcomingN(items, 1, now);
  return u[0] ?? null;
}

export function Schedule({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const now = new Date();
  const display = block.display ?? 'list';

  const countdown = pickCountdownTarget(block.items, now);
  const listItems = upcomingN(block.items, 8, now);
  const heading = pickLocale(block.heading, lang, fallback);

  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-schedule ff-schedule-display-${display} ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-schedule-inner">
        {heading ? <h2>{heading}</h2> : null}

        {(display === 'countdown' || display === 'all') && countdown && (
          <CountdownTile
            instanceId={`${block.id}-cd`}
            name={pickLocale(countdown.item.name, lang, fallback)}
            targetIso={countdown.at.toISOString()}
          />
        )}
        {(display === 'countdown' || display === 'all') && !countdown && (
          <p className="ff-schedule-empty">No upcoming events.</p>
        )}

        {display === 'calendar' && (
          <Calendar items={block.items} now={now} />
        )}

        {/* v0.0.108 — countdown mode also shows the upcoming list under the
            tile. Operators picking "countdown only" expected the rest of
            their events to remain visible; the previous behaviour silently
            hid items beyond the next one, which read as a bug. */}
        {(display === 'list' || display === 'all' || display === 'countdown') && (
          <ul className="ff-schedule-list">
            {listItems.length === 0 ? (
              <li className="ff-schedule-empty">No upcoming events.</li>
            ) : null}
            {listItems.map((u, i) => {
              const name = pickLocale(u.item.name, lang, fallback);
              const desc = pickLocale(u.item.description, lang, fallback);
              return (
                <li key={i} className="ff-schedule-row">
                  <time
                    className="ff-schedule-when"
                    dateTime={u.at.toISOString()}
                    data-ff-schedule-local={u.at.toISOString()}
                  >
                    {u.at.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'}
                  </time>
                  <div className="ff-schedule-body">
                    <div className="ff-schedule-name">
                      {u.item.link_url ? (
                        <a href={u.item.link_url} target="_blank" rel="noopener noreferrer">
                          {name}
                        </a>
                      ) : (
                        name
                      )}
                    </div>
                    {desc ? (
                      <div className="ff-schedule-desc">{desc}</div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* One tiny script: converts UTC timestamps to visitor-local format in
            the list, and bumps the countdown every second. Written as a raw
            string so the renderer emits it inline (React's
            dangerouslySetInnerHTML path). No external bundle required. */}
        <script
          dangerouslySetInnerHTML={{
            __html: buildClientScript(),
          }}
        />
      </div>
    </section>
  );
}

/**
 * Countdown tile. We render a server-side `now` value that's likely stale by
 * the time the page loads — the inline script immediately recomputes from
 * `data-ff-countdown-target` (ISO 8601) so no flicker is visible longer than
 * a paint.
 */
function CountdownTile({
  instanceId,
  name,
  targetIso,
}: {
  instanceId: string;
  name: string;
  targetIso: string;
}): React.ReactElement {
  const target = new Date(targetIso);
  const diff = target.getTime() - Date.now();
  return (
    <div className="ff-schedule-countdown" id={instanceId}>
      <div className="ff-schedule-countdown-name">{name}</div>
      <div
        className="ff-schedule-countdown-clock"
        data-ff-countdown-target={targetIso}
      >
        {formatDuration(diff)}
      </div>
    </div>
  );
}

function Calendar({ items, now }: { items: ScheduleItem[]; now: Date }): React.ReactElement {
  // Simple current-month grid. Finds which days of the visible month contain
  // at least one upcoming event instance (scanning up to 60 days out for
  // recurrence expansion).
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const startDayOfWeek = firstOfMonth.getUTCDay(); // 0 = Sunday

  const daysWithEvents = new Set<number>();
  const horizon = new Date(firstOfMonth.getTime() + 62 * MS_PER_DAY);
  for (const it of items) {
    let cursor = nextInstance(it, firstOfMonth);
    const rec = it.recurrence ?? 'none';
    let safety = 0;
    while (cursor && cursor.getTime() < horizon.getTime() && safety < 400) {
      if (cursor.getUTCFullYear() === year && cursor.getUTCMonth() === month) {
        daysWithEvents.add(cursor.getUTCDate());
      }
      if (rec === 'none') break;
      cursor = step(cursor, rec);
      safety++;
    }
  }

  const cells: Array<{ day: number | null }> = [];
  for (let i = 0; i < startDayOfWeek; i++) cells.push({ day: null });
  for (let d = 1; d <= daysInMonth; d++) cells.push({ day: d });
  while (cells.length % 7 !== 0) cells.push({ day: null });

  const monthLabel = firstOfMonth.toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <div className="ff-schedule-calendar">
      <div className="ff-schedule-calendar-head">{monthLabel}</div>
      <div className="ff-schedule-calendar-grid">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <div key={d} className="ff-schedule-calendar-weekday">{d}</div>
        ))}
        {cells.map((c, i) => {
          if (c.day === null) return <div key={i} className="ff-schedule-calendar-cell ff-schedule-calendar-cell-empty" />;
          const hasEvent = daysWithEvents.has(c.day);
          return (
            <div
              key={i}
              className={`ff-schedule-calendar-cell ${hasEvent ? 'ff-schedule-calendar-cell-event' : ''}`}
            >
              <span className="ff-schedule-calendar-day">{c.day}</span>
              {hasEvent ? <span className="ff-schedule-calendar-dot" aria-hidden="true" /> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Build the inline client script. Kept as a plain string so it survives
 * React's renderToString unchanged. Does two things:
 *   1. For every `.ff-schedule-countdown-clock[data-ff-countdown-target]`
 *      element, set up a 1 Hz tick that rewrites its text content.
 *   2. For every `time[data-ff-schedule-local]` element, replace the UTC
 *      text with a visitor-local format.
 */
function buildClientScript(): string {
  return `
(function () {
  function fmtDuration(ms) {
    if (ms <= 0) return '0s';
    var d = Math.floor(ms / 86400000);
    var h = Math.floor((ms % 86400000) / 3600000);
    var m = Math.floor((ms % 3600000) / 60000);
    var s = Math.floor((ms % 60000) / 1000);
    var parts = [];
    if (d > 0) parts.push(d + 'd');
    if (d > 0 || h > 0) parts.push(h + 'h');
    if (d > 0 || h > 0 || m > 0) parts.push(m + 'm');
    parts.push(s + 's');
    return parts.join(' ');
  }
  function bootCountdowns() {
    var els = document.querySelectorAll('.ff-schedule-countdown-clock[data-ff-countdown-target]');
    els.forEach(function (el) {
      var target = new Date(el.getAttribute('data-ff-countdown-target')).getTime();
      function tick() {
        var diff = target - Date.now();
        el.textContent = fmtDuration(diff);
        if (diff <= 0) {
          el.classList.add('ff-schedule-countdown-done');
        }
      }
      tick();
      setInterval(tick, 1000);
    });
  }
  function bootLocalTimes() {
    var els = document.querySelectorAll('time[data-ff-schedule-local]');
    // Honour the document's <html lang="..."> — the renderer sets it from
    // the active site language. Falls back to 'en-US' only when the lang
    // attribute is missing or empty.
    var docLang = (document.documentElement && document.documentElement.lang) || '';
    var locale = docLang && docLang.length > 0 ? docLang : 'en-US';
    var fmt;
    try {
      fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' });
    } catch (e) {
      // Some old engines reject options bag — fall back to the default.
      fmt = new Intl.DateTimeFormat(locale);
    }
    els.forEach(function (el) {
      try {
        var d = new Date(el.getAttribute('data-ff-schedule-local'));
        el.textContent = fmt.format(d);
      } catch (e) { /* leave UTC fallback */ }
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { bootCountdowns(); bootLocalTimes(); });
  } else {
    bootCountdowns();
    bootLocalTimes();
  }
})();
  `.trim();
}
