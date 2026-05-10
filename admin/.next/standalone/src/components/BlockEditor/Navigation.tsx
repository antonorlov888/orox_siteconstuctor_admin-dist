'use client';

import type { NavigationBlock, LocalizedText } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

export default function NavigationEditor({
  block,
  onChange,
  strings,
}: {
  block: NavigationBlock;
  onChange: (next: NavigationBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof NavigationBlock>(k: K, v: NavigationBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  // Stage 3d — each text input reads/writes the active locale's branch of
  // its LocalizedText field. Single-language sites see plain strings
  // round-trip unchanged (see setLocaleText).
  const title = useLocalizedField(block.title, (next) => set('title', next));
  const menu = useLocaleHelpers();

  return (
    <div>
      <label>
        <span>{s.nav_title}</span>
        <input
          className="input"
          value={title.value}
          onChange={(e) => title.onChange(e.target.value)}
        />
      </label>
      <label>
        <span>{s.nav_phone}</span>
        <input
          className="input"
          value={block.phone ?? ''}
          onChange={(e) => set('phone', e.target.value || undefined)}
        />
      </label>
      <label>
        <span>{s.nav_logo_ref}</span>
        <input
          className="input"
          value={block.logo_ref ?? ''}
          onChange={(e) => set('logo_ref', e.target.value || undefined)}
          placeholder={s.nav_logo_ref_placeholder}
        />
      </label>
      <div className="card" style={{ marginTop: 8 }}>
        <div className="row">
          <h4 style={{ margin: 0 }}>{s.nav_menu_items}</h4>
          <div className="spacer" />
          <button
            className="btn small secondary"
            type="button"
            onClick={() =>
              set('menu', [...block.menu, { label: '', anchor: '' }])
            }
          >
            {s.common_add}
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
                  placeholder={s.nav_menu_label_placeholder}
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
                  {s.common_remove}
                </button>
              </div>
              <div className="row" style={{ marginTop: 6 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder={s.nav_menu_anchor_placeholder}
                  value={m.anchor}
                  disabled={Boolean(m.url)}
                  onChange={(e) => {
                    const copy = [...block.menu];
                    copy[i] = { ...copy[i], anchor: e.target.value };
                    set('menu', copy);
                  }}
                />
                <span className="dim small" style={{ padding: '0 4px' }}>{s.nav_menu_or}</span>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder={s.nav_menu_url_placeholder}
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
                {s.nav_menu_url_hint}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
