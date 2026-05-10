'use client';

import type { QABlock, QAVisibility, QAMode } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';

/**
 * v0.0.79 — Q&A inbox block editor. The block itself only carries display
 * config; actual question/answer threads live on the host VM. The
 * dedicated Inbox tab in the site editor (server-loaded via
 * `/api/sites/<host>/<slug>/qa`) is where the operator triages threads.
 */
export default function QAEditor({
  block,
  onChange,
}: {
  block: QABlock;
  onChange: (next: QABlock) => void;
}) {
  function set<K extends keyof QABlock>(k: K, v: QABlock[K]) {
    onChange({ ...block, [k]: v });
  }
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
        <span>Heading</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
          placeholder="Investor questions"
        />
      </label>

      <label>
        <span>Intro (optional)</span>
        <textarea
          className="input"
          rows={3}
          value={intro.value}
          onChange={(e) => intro.onChange(e.target.value)}
          placeholder="Submit your question and we will reply by email within two business days."
        />
      </label>

      <label className="row" style={{ alignItems: 'center', gap: 8 }}>
        <span style={{ minWidth: 90 }}>Mode</span>
        <select
          className="input"
          value={mode}
          onChange={(e) => set('mode', e.target.value as QAMode)}
        >
          <option value="request_form">Request form — questions stay private (recommended)</option>
          <option value="public_thread">Public thread — every visitor sees other Q&amp;A</option>
        </select>
      </label>
      <p className="dim small" style={{ marginTop: 4, marginBottom: 12 }}>
        Request form is the safer default for a closed disclosure site: visitors submit, the GP triages in the Inbox, and replies happen privately by email. Public thread restores the legacy v0.0.79 forum behaviour.
      </p>

      <label className="row" style={{ alignItems: 'center', gap: 8 }}>
        <span style={{ minWidth: 90 }}>Visibility</span>
        <select
          className="input"
          value={visibility}
          onChange={(e) => set('visibility', e.target.value as QAVisibility)}
        >
          <option value="public">Public — anyone with the URL can submit</option>
          <option value="gated">Gated — investor login required (v0.0.80+)</option>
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
          <span style={{ fontWeight: 600 }}>Hide submitter email from other investors</span>
          <span className="dim small" style={{ display: 'block' }}>
            The GP still sees the email in the admin inbox. Other site
            visitors see &ldquo;Anonymous&rdquo; next to the question.
          </span>
        </span>
      </label>

      <p className="dim small" style={{ marginTop: 16 }}>
        Submitted threads land in the <strong>Inbox</strong> tab. Approve
        or hide each one before any answer becomes visible to other
        visitors.
      </p>
    </div>
  );
}
