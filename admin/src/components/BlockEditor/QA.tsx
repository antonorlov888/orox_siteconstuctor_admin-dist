'use client';

import type { QABlock, QAVisibility, QAMode } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

/**
 * v0.0.79 — Q&A inbox block editor. The block itself only carries display
 * config; actual question/answer threads live on the host VM. The
 * dedicated Inbox tab in the site editor (server-loaded via
 * `/api/sites/<host>/<slug>/qa`) is where the operator triages threads.
 */
export default function QAEditor({
  block,
  onChange,
  strings,
}: {
  block: QABlock;
  onChange: (next: QABlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof QABlock>(k: K, v: QABlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const heading = useLocalizedField(block.heading, (next) => set('heading', next));
  const intro = useLocalizedField(block.intro, (next) =>
    set('intro', next === '' && typeof block.intro !== 'object' ? undefined : next),
  );
  const visibility: QAVisibility = block.visibility ?? 'public';
  // iter-3 B8: 'request_form' is the SPV-appropriate default — questions
  // go to the GP's Inbox, not to a public forum.
  const mode: QAMode = block.mode ?? 'request_form';

  return (
    <div>
      <label>
        <span>{s.qa_heading}</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
          placeholder={s.qa_heading_placeholder}
        />
      </label>

      <label>
        <span>{s.qa_intro}</span>
        <textarea
          className="input"
          rows={3}
          value={intro.value}
          onChange={(e) => intro.onChange(e.target.value)}
          placeholder={s.qa_intro_placeholder}
        />
      </label>

      <label className="row" style={{ alignItems: 'center', gap: 8 }}>
        <span style={{ minWidth: 90 }}>{s.qa_mode}</span>
        <select
          className="input"
          value={mode}
          onChange={(e) => set('mode', e.target.value as QAMode)}
        >
          <option value="request_form">{s.qa_mode_request_form}</option>
          <option value="public_thread">{s.qa_mode_public_thread}</option>
        </select>
      </label>
      <p className="dim small" style={{ marginTop: 4, marginBottom: 12 }}>
        {s.qa_mode_hint}
      </p>

      <label className="row" style={{ alignItems: 'center', gap: 8 }}>
        <span style={{ minWidth: 90 }}>{s.qa_visibility}</span>
        <select
          className="input"
          value={visibility}
          onChange={(e) => set('visibility', e.target.value as QAVisibility)}
        >
          <option value="public">{s.qa_visibility_public}</option>
          <option value="gated">{s.qa_visibility_gated}</option>
        </select>
      </label>

      {/* iter-3 B8: anonymous toggle only matters for public_thread mode.
          In request_form mode no other investor sees the question at all. */}
      <label
        style={{
          display: mode === 'public_thread' ? 'flex' : 'none',
          alignItems: 'flex-start',
          gap: 8,
          marginTop: 12,
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          checked={block.anonymous_to_other_investors === true}
          onChange={(e) => set('anonymous_to_other_investors', e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span>
          <span style={{ fontWeight: 600 }}>{s.qa_anonymous_label}</span>
          <span className="dim small" style={{ display: 'block' }}>
            {s.qa_anonymous_help}
          </span>
        </span>
      </label>

      <p className="dim small" style={{ marginTop: 16 }}>
        {s.qa_inbox_hint}
      </p>
    </div>
  );
}
