'use client';

import type { NavigationBlock, LocalizedText } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';

export default function NavigationEditor({
  block,
  onChange,
}: {
  block: NavigationBlock;
  onChange: (next: NavigationBlock) => void;
}) {
  function set<K extends keyof NavigationBlock>(k: K, v: NavigationBlock[K]) {
    onChange({ ...block, [k]: v });
  }

  // Stage 3d — each text input reads/writes the active locale's branch of
  // its LocalizedText field. Single-language sites see plain strings
  // round-trip unchanged (see setLocaleText).
  const title = useLocalizedField(block.title, (next) => set('title', next));
  const menu = useLocaleHelpers();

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
      <label>
        <span>Phone (optional)</span>
        <input
          className="input"
          value={block.phone ?? ''}
          onChange={(e) => set('phone', e.target.value || undefined)}
        />
      </label>
      <label>
        <span>Logo ref (optional)</span>
        <input
          className="input"
          value={block.logo_ref ?? ''}
          onChange={(e) => set('logo_ref', e.target.value || undefined)}
          placeholder="file_ref returned from asset upload"
        />
      </label>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>Menu items</h4>
          <div className="spacer" />
          <button
            className="btn small secondary"
            type="button"
            onClick={() =>
              set('menu', [...block.menu, { label: '', anchor: '' }])
            }
          >
            + add
          </button>
        </div>
        {block.menu.map((m, i) => {
          const label = menu.get(m.label);
          return (
            <div
              key={i}
              style={{ marginTop: 8, padding: 8, border: '1px solid var(--border)', borderRadius: 4 }}
            >
              <div className="row">
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Label"
                  value={label}
                  onChange={(e) => {
                    const nextLabel: LocalizedText = menu.set(m.label, e.target.value);
                    const copy = [...block.menu];
                    copy[i] = { ...copy[i], label: nextLabel };
                    set('menu', copy);
                  }}
                />
                <button
                  className="btn small danger"
                  type="button"
                  onClick={() =>
                    set(
                      'menu',
                      block.menu.filter((_, j) => j !== i)
                    )
                  }
                >
                  remove
                </button>
              </div>
              <div className="row" style={{ marginTop: 6 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="#anchor on same page (e.g. about)"
                  value={m.anchor}
                  disabled={Boolean(m.url)}
                  onChange={(e) => {
                    const copy = [...block.menu];
                    copy[i] = { ...copy[i], anchor: e.target.value };
                    set('menu', copy);
                  }}
                />
                <span className="dim small" style={{ padding: '0 4px' }}>or</span>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="URL — /site/other-slug/  or  https://external.com"
                  value={m.url ?? ''}
                  onChange={(e) => {
                    const copy = [...block.menu];
                    const v = e.target.value.trim();
                    copy[i] = { ...copy[i], url: v.length > 0 ? v : undefined };
                    set('menu', copy);
                  }}
                />
              </div>
              <p className="small dim" style={{ margin: '4px 0 0' }}>
                If URL is set it wins; the anchor field is ignored. Use{' '}
                <code className="mono">/site/&lt;slug&gt;/</code> to link to
                another site on the same host.
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
