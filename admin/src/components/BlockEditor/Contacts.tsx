'use client';

import { useMemo } from 'react';
import type { ContactsBlock } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

/**
 * Contacts editor.
 *
 * Bug 6 investigation note: Anton reported the Contacts block "works
 * strangely" without a concrete symptom. Review of the wiring (editor →
 * schema → renderer in vms/renderer/src/blocks/Contacts.tsx) did not turn
 * up a concrete defect; every field (address / phone / email / hours /
 * map_embed) is plumbed through correctly. The most likely source of
 * surprise is map_embed: the renderer's sanitizer silently drops anything
 * that isn't a Google / Yandex / OSM iframe (see
 * vms/renderer/src/blocks/sanitize.ts). If the user pastes a "Share" link
 * or a shortened goo.gl URL instead of the full <iframe> embed HTML, it
 * disappears from the page without feedback.
 *
 * This editor now surfaces a small inline check so the user sees the same
 * validation the renderer will apply. No schema change.
 *
 * Stage 3d — address and hours localise; phone/email/map_embed stay plain.
 */

const MAP_EMBED_ALLOWED_PREFIXES = [
  'https://www.google.com/maps/embed',
  'https://maps.google.com/maps',
  'https://yandex.com/map-widget/',
  'https://yandex.ru/map-widget/',
  'https://www.openstreetmap.org/export/embed.html',
];

function validateMapEmbed(raw: string): { ok: boolean; reason?: string; src?: string } {
  if (!raw.trim()) return { ok: true };
  const m = /<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(raw);
  if (!m) {
    return { ok: false, reason: 'Paste the full <iframe …> HTML — a bare URL / "Share" link is not accepted.' };
  }
  const src = m[1];
  const match = MAP_EMBED_ALLOWED_PREFIXES.some((p) => src.startsWith(p));
  if (!match) {
    return {
      ok: false,
      src,
      reason: `iframe src must start with one of: ${MAP_EMBED_ALLOWED_PREFIXES.join(', ')}. Use the provider's "Embed map" / "Embed iframe" option.`,
    };
  }
  return { ok: true, src };
}

export default function ContactsEditor({
  block,
  onChange,
  strings,
}: {
  block: ContactsBlock;
  onChange: (next: ContactsBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof ContactsBlock>(k: K, v: ContactsBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const address = useLocalizedField(block.address, (next) =>
    set('address', next === '' && typeof block.address !== 'object' ? undefined : next),
  );
  const hours = useLocalizedField(block.hours, (next) =>
    set('hours', next === '' && typeof block.hours !== 'object' ? undefined : next),
  );
  const mapCheck = useMemo(() => validateMapEmbed(block.map_embed ?? ''), [block.map_embed]);
  return (
    <div>
      <label>
        <span>{s.contacts_address}</span>
        <input
          className="input"
          value={address.value}
          onChange={(e) => address.onChange(e.target.value)}
        />
      </label>
      <div className="row">
        <label style={{ flex: 1 }}>
          <span>{s.contacts_phone}</span>
          <input className="input" value={block.phone ?? ''} onChange={(e) => set('phone', e.target.value || undefined)} />
        </label>
        <label style={{ flex: 1 }}>
          <span>{s.contacts_email}</span>
          <input className="input" type="email" value={block.email ?? ''} onChange={(e) => set('email', e.target.value || undefined)} />
        </label>
        <label style={{ flex: 1 }}>
          <span>{s.contacts_hours}</span>
          <input
            className="input"
            value={hours.value}
            onChange={(e) => hours.onChange(e.target.value)}
          />
        </label>
      </div>
      <label>
        <span>{s.contacts_map_embed}</span>
        <textarea className="textarea" value={block.map_embed ?? ''} onChange={(e) => set('map_embed', e.target.value || undefined)} />
      </label>
      {block.map_embed ? (
        mapCheck.ok ? (
          <p className="ok small" style={{ marginTop: 4 }}>
            {s.contacts_map_ok}{mapCheck.src ? ` · src: ${mapCheck.src.slice(0, 80)}${mapCheck.src.length > 80 ? '…' : ''}` : ''}
          </p>
        ) : (
          <p className="error small" style={{ marginTop: 4 }}>
            {s.contacts_map_invalid_prefix}{mapCheck.reason}
          </p>
        )
      ) : null}
    </div>
  );
}
