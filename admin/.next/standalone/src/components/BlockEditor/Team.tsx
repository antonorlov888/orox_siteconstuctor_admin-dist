'use client';

import type { TeamBlock, TeamMember } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import ImageUpload from './ImageUpload';
import CtaSlotEditor from './CtaSlotEditor';

/**
 * Stage 3c — People Grid editor. One entry per teammate/advisor.
 * Photo uploads reuse the shared ImageUpload component (5 MB cap, PNG/
 * JPEG/WEBP/GIF/SVG allow-list server-side). LinkedIn/email are optional.
 *
 * Stage 3d — heading, name, title, bio localise per active locale.
 */
export default function TeamEditor({
  block,
  onChange,
  hostId,
  slug,
}: {
  block: TeamBlock;
  onChange: (next: TeamBlock) => void;
  hostId: string;
  slug: string;
}) {
  function set<K extends keyof TeamBlock>(k: K, v: TeamBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  const field = useLocaleHelpers();

  function updateItem(i: number, patch: Partial<TeamMember>): void {
    set('items', block.items.map((m, j) => (i === j ? { ...m, ...patch } : m)));
  }
  function addItem(): void {
    set('items', [...block.items, { name: '', title: '' }]);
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
            placeholder="Team"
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
          <h4 style={{ margin: 0 }}>People</h4>
          <div className="spacer" />
          <button type="button" className="btn small secondary" onClick={addItem}>
            + add person
          </button>
        </div>
        {block.items.length === 0 && (
          <p className="dim small" style={{ marginTop: 8 }}>
            No team members yet. Add one with the button above.
          </p>
        )}
        {block.items.map((m, i) => {
          const displayName = field.get(m.name);
          return (
            <div key={i} className="card" style={{ marginTop: 8 }}>
              <div className="row">
                <label style={{ flex: 1 }}>
                  <span>Name</span>
                  <input
                    className="input"
                    value={field.get(m.name)}
                    onChange={(e) => updateItem(i, { name: field.set(m.name, e.target.value) })}
                  />
                </label>
                <label style={{ flex: 1 }}>
                  <span>Title</span>
                  <input
                    className="input"
                    value={field.get(m.title)}
                    onChange={(e) => updateItem(i, { title: field.set(m.title, e.target.value) })}
                    placeholder="Managing Partner"
                  />
                </label>
              </div>
              <label>
                <span>Bio (optional)</span>
                <textarea
                  className="input"
                  rows={3}
                  value={field.get(m.bio)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const next = field.set(m.bio, raw);
                    // Preserve the undefined-when-empty shape for plain strings
                    // on single-language sites, matching Hero/Contacts.
                    if (raw === '' && typeof m.bio !== 'object') {
                      updateItem(i, { bio: undefined });
                    } else {
                      updateItem(i, { bio: next });
                    }
                  }}
                />
              </label>
              <ImageUpload
                hostId={hostId}
                slug={slug}
                label={`${displayName || 'Person'} — photo`}
                value={m.photo_ref}
                onUploaded={(ref) => updateItem(i, { photo_ref: ref })}
                onRemoved={() => updateItem(i, { photo_ref: undefined })}
              />
              <div className="row">
                <label style={{ flex: 1 }}>
                  <span>LinkedIn URL (optional)</span>
                  <input
                    className="input"
                    value={m.linkedin_url ?? ''}
                    onChange={(e) => updateItem(i, { linkedin_url: e.target.value || undefined })}
                    placeholder="https://linkedin.com/in/…"
                  />
                </label>
                <label style={{ flex: 1 }}>
                  <span>Email (optional)</span>
                  <input
                    className="input"
                    value={m.email ?? ''}
                    onChange={(e) => updateItem(i, { email: e.target.value || undefined })}
                    placeholder="name@example.com"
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
            </div>
          );
        })}
      </div>
      <CtaSlotEditor
        value={block.cta_slot}
        onChange={(next) => set('cta_slot', next)}
      />
    </div>
  );
}
