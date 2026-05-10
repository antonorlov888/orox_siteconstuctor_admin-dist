'use client';

import type { CapitalBlock, CapitalRow } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';

/**
 * v0.0.82 — Capital tracker block editor. Manual row entry — CSV
 * upload is post-MVP. Each row is the LP's authoritative position.
 *
 * Reminder for the GP entering data: the renderer NEVER ships these
 * rows in the static HTML. The host returns each row only to the
 * matching investor via the session cookie. Bad data leaks here are
 * limited to the GP's own admin VM.
 */
export default function CapitalEditor({
  block,
  onChange,
}: {
  block: CapitalBlock;
  onChange: (next: CapitalBlock) => void;
}) {
  const heading = useLocalizedField(block.heading, (next) =>
    onChange({ ...block, heading: next === '' && typeof block.heading !== 'object' ? undefined : next }),
  );

  function setField<K extends keyof CapitalBlock>(k: K, v: CapitalBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  function setRow(i: number, patch: Partial<CapitalRow>) {
    const rows = block.rows.slice();
    rows[i] = { ...rows[i], ...patch };
    onChange({ ...block, rows });
  }
  function removeRow(i: number) {
    const rows = block.rows.slice();
    rows.splice(i, 1);
    onChange({ ...block, rows });
  }
  function addRow() {
    onChange({
      ...block,
      rows: [
        ...block.rows,
        { investor_email: '', committed: 0, called: 0, distributed: 0, nav: 0 },
      ],
    });
  }

  const ccy = block.currency ?? 'USD';

  return (
    <div>
      <label>
        <span>Heading (optional)</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
          placeholder="Capital position"
        />
      </label>

      <div className="row" style={{ alignItems: 'center', gap: 8, marginTop: 8 }}>
        <label style={{ minWidth: 90 }}>
          <span>Currency</span>
          <input
            className="input mono"
            style={{ width: 80 }}
            value={ccy}
            onChange={(e) => setField('currency', e.target.value.toUpperCase().slice(0, 3))}
            placeholder="USD"
          />
        </label>
        <label style={{ marginLeft: 16 }}>
          <input
            type="checkbox"
            checked={block.show_nav_history === true}
            onChange={(e) => setField('show_nav_history', e.target.checked)}
          />
          {' '}Show NAV history sparkline
        </label>
      </div>

      <div style={{ marginTop: 16 }}>
        <div className="row" style={{ alignItems: 'baseline' }}>
          <strong>Rows</strong>
          <span className="dim small">{block.rows.length} investor{block.rows.length === 1 ? '' : 's'}</span>
          <span className="spacer" />
          <button type="button" className="btn small" onClick={addRow}>+ Add row</button>
        </div>
        <p className="dim small" style={{ marginTop: 4 }}>
          Each row is keyed by <code className="mono">investor_email</code>;
          the LP sees only the row whose email matches their portal session.
        </p>

        {block.rows.map((row, i) => (
          <div className="card" key={`${i}-${row.investor_email}`} style={{ marginTop: 8 }}>
            <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
              <label style={{ flex: 2 }}>
                <span>Investor email</span>
                <input
                  type="email"
                  className="input"
                  value={row.investor_email}
                  onChange={(e) => setRow(i, { investor_email: e.target.value })}
                  placeholder="lp@fund.example"
                />
              </label>
              <button type="button" className="btn small danger" onClick={() => removeRow(i)}>Remove</button>
            </div>
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <label style={{ flex: 1 }}>
                <span>Committed ({ccy})</span>
                <input
                  type="number"
                  className="input mono"
                  value={row.committed}
                  onChange={(e) => setRow(i, { committed: Number(e.target.value) || 0 })}
                />
              </label>
              <label style={{ flex: 1 }}>
                <span>Called</span>
                <input
                  type="number"
                  className="input mono"
                  value={row.called}
                  onChange={(e) => setRow(i, { called: Number(e.target.value) || 0 })}
                />
              </label>
              <label style={{ flex: 1 }}>
                <span>Distributed</span>
                <input
                  type="number"
                  className="input mono"
                  value={row.distributed}
                  onChange={(e) => setRow(i, { distributed: Number(e.target.value) || 0 })}
                />
              </label>
              <label style={{ flex: 1 }}>
                <span>NAV</span>
                <input
                  type="number"
                  className="input mono"
                  value={row.nav}
                  onChange={(e) => setRow(i, { nav: Number(e.target.value) || 0 })}
                />
              </label>
            </div>
            <label style={{ marginTop: 8, display: 'block' }}>
              <span>Last updated (ISO date, optional)</span>
              <input
                className="input mono small"
                style={{ width: 200 }}
                value={row.last_updated || ''}
                onChange={(e) => setRow(i, { last_updated: e.target.value || undefined })}
                placeholder="2026-05-09"
              />
            </label>

            {/* v0.0.108 — NAV history points. Pre-v0.0.108 the show_nav_history
                checkbox toggled rendering but there was no input for the
                points themselves, so the sparkline always rendered empty.
                Each point is {ts: ISO date, nav: number}; the renderer
                draws a simple SVG sparkline over them when the toggle is on. */}
            {block.show_nav_history && (
              <div style={{ marginTop: 8 }}>
                <div className="row" style={{ alignItems: 'baseline' }}>
                  <strong className="small">NAV history points</strong>
                  <span className="dim small">{(row.nav_history?.length ?? 0)} pts</span>
                  <span className="spacer" />
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      const pts = (row.nav_history ?? []).slice();
                      pts.push({ ts: new Date().toISOString().slice(0, 10), nav: row.nav });
                      setRow(i, { nav_history: pts });
                    }}
                  >+ Add point</button>
                </div>
                {(row.nav_history ?? []).map((pt, j) => (
                  <div className="row" key={j} style={{ gap: 6, marginTop: 4 }}>
                    <input
                      className="input mono small"
                      style={{ width: 140 }}
                      value={pt.ts}
                      onChange={(e) => {
                        const pts = (row.nav_history ?? []).slice();
                        pts[j] = { ...pts[j], ts: e.target.value };
                        setRow(i, { nav_history: pts });
                      }}
                      placeholder="2026-05-01"
                    />
                    <input
                      type="number"
                      className="input mono small"
                      style={{ width: 140 }}
                      value={pt.nav}
                      onChange={(e) => {
                        const pts = (row.nav_history ?? []).slice();
                        pts[j] = { ...pts[j], nav: Number(e.target.value) || 0 };
                        setRow(i, { nav_history: pts });
                      }}
                    />
                    <button
                      type="button"
                      className="btn small danger"
                      onClick={() => {
                        const pts = (row.nav_history ?? []).slice();
                        pts.splice(j, 1);
                        setRow(i, { nav_history: pts });
                      }}
                    >×</button>
                  </div>
                ))}
                {(row.nav_history?.length ?? 0) === 0 && (
                  <p className="dim small" style={{ marginTop: 4 }}>
                    Add at least 2 points to draw a sparkline. Sorted ascending by date at render time.
                  </p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
