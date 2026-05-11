'use client';

import type { LoginBlock } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

/**
 * v0.0.127 — Login block editor.
 *
 * The block has only three operator-authored fields (heading, intro,
 * button label). All real behaviour — magic-link minting, NDA copy,
 * accreditation requirement — comes from the site-level
 * `investor_portal` config (Investors panel) and the renderer-side form.
 *
 * Operator note: rendered as nothing on the public site when
 * `investor_portal.enabled` is false, so an operator can drop the
 * block in advance and toggle the portal on later from the Investors
 * tab. The block surfaces a warning banner when the portal is OFF so
 * the operator isn't surprised by a blank page.
 */
export default function LoginEditor({
  block,
  onChange,
  strings,
}: {
  block: LoginBlock;
  onChange: (next: LoginBlock) => void;
  strings: BlockEditorStrings;
}) {
  const s = strings;
  function set<K extends keyof LoginBlock>(k: K, v: LoginBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  const intro = useLocalizedField(block.intro, (next) =>
    set('intro', next === '' && typeof block.intro !== 'object' ? undefined : next),
  );
  const buttonLabel = useLocalizedField(block.button_label, (next) =>
    set('button_label', next === '' && typeof block.button_label !== 'object' ? undefined : next),
  );

  return (
    <div>
      <p
        className="dim small"
        style={{
          background: 'var(--bg-elev-2, #2a2d33)',
          padding: '8px 12px',
          borderRadius: 6,
          borderLeft: '3px solid var(--accent, #4c8dff)',
          marginTop: 0,
          marginBottom: 12,
        }}
      >
        {s.login_portal_hint}
      </p>

      <label>
        <span>{s.login_heading_label}</span>
        <input
          className="input"
          value={heading.value}
          placeholder={s.login_heading_placeholder}
          onChange={(e) => heading.onChange(e.target.value)}
        />
      </label>

      <label>
        <span>{s.login_intro_label}</span>
        <textarea
          className="input"
          rows={3}
          value={intro.value}
          placeholder={s.login_intro_placeholder}
          onChange={(e) => intro.onChange(e.target.value)}
        />
      </label>

      <label>
        <span>{s.login_button_label_label}</span>
        <input
          className="input"
          value={buttonLabel.value}
          placeholder={s.login_button_label_placeholder}
          onChange={(e) => buttonLabel.onChange(e.target.value)}
        />
      </label>
    </div>
  );
}
