'use client';

import type { EmbedBlock, EmbedMode } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';

/**
 * Stage 3c — Custom Embed editor. Two modes: paste HTML, or supply an
 * external URL. Both paths render into a sandboxed iframe
 * (`sandbox="allow-scripts"`). No unsafe-HTML opt-out — Anton's call
 * (§12.3 #7, 2026-04-22).
 *
 * The prominent warning below the mode picker makes the sandbox story
 * visible to authors before they go hunting for a way to break out.
 *
 * Stage 3d — heading localises; `content` stays plain (see schema comment
 * on EmbedBlock — per-language embeds are opt-in via visibility toggle).
 */
export default function EmbedEditor({
  block,
  onChange,
}: {
  block: EmbedBlock;
  onChange: (next: EmbedBlock) => void;
}) {
  function set<K extends keyof EmbedBlock>(k: K, v: EmbedBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  return (
    <div>
      <label>
        <span>Heading (optional)</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
        />
      </label>
      <div className="row">
        <label style={{ flex: 1 }}>
          <span>Mode</span>
          <select
            className="input"
            value={block.mode}
            onChange={(e) => set('mode', e.target.value as EmbedMode)}
          >
            <option value="html">Paste HTML</option>
            <option value="url">External URL</option>
          </select>
        </label>
        <label style={{ flex: 1, minWidth: 120 }}>
          <span>Height (px)</span>
          <input
            className="input"
            type="number"
            min={100}
            step={10}
            value={block.height ?? 500}
            onChange={(e) => {
              const raw = e.target.value;
              set('height', raw === '' ? undefined : Number(raw));
            }}
          />
        </label>
        <label style={{ flex: 1, minWidth: 120 }}>
          <span>Width (CSS)</span>
          <input
            className="input"
            value={block.width ?? '100%'}
            onChange={(e) => set('width', e.target.value || undefined)}
            placeholder="100% or 640px"
          />
        </label>
      </div>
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
        <strong>Sandbox enforced.</strong> The embed runs in an iframe with{' '}
        <code className="mono">sandbox=&quot;allow-scripts&quot;</code>. It cannot access cookies,
        storage, or the rest of the page — so widgets that need to reach into
        the host (most chat widgets, some analytics) will not work here.
      </p>
      {block.mode === 'url' ? (
        <label>
          <span>Iframe URL</span>
          <input
            className="input"
            value={block.content}
            onChange={(e) => set('content', e.target.value)}
            placeholder="https://calendar.google.com/… or https://docs.google.com/…"
          />
        </label>
      ) : (
        <label>
          <span>HTML content</span>
          <textarea
            className="input mono"
            rows={10}
            value={block.content}
            onChange={(e) => set('content', e.target.value)}
            placeholder={'<!doctype html>\n<html><body>\n  <p>Your widget HTML / JS here.</p>\n</body></html>'}
          />
        </label>
      )}
    </div>
  );
}
