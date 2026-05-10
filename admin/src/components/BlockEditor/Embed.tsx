'use client';

import type { EmbedBlock, EmbedMode } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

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
  strings,
}: {
  block: EmbedBlock;
  onChange: (next: EmbedBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof EmbedBlock>(k: K, v: EmbedBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const heading = useLocalizedField(block.heading, (next) =>
    set('heading', next === '' && typeof block.heading !== 'object' ? undefined : next),
  );
  return (
    <div>
      <label>
        <span>{s.embed_heading}</span>
        <input
          className="input"
          value={heading.value}
          onChange={(e) => heading.onChange(e.target.value)}
        />
      </label>
      <div className="row">
        <label style={{ flex: 1 }}>
          <span>{s.embed_mode}</span>
          <select
            className="input"
            value={block.mode}
            onChange={(e) => set('mode', e.target.value as EmbedMode)}
          >
            <option value="html">{s.embed_mode_html}</option>
            <option value="url">{s.embed_mode_url}</option>
          </select>
        </label>
        <label style={{ flex: 1, minWidth: 120 }}>
          <span>{s.embed_height}</span>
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
          <span>{s.embed_width}</span>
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
        {s.embed_sandbox_warning}
      </p>
      {block.mode === 'url' ? (
        <label>
          <span>{s.embed_iframe_url}</span>
          <input
            className="input"
            value={block.content}
            onChange={(e) => set('content', e.target.value)}
            placeholder="https://calendar.google.com/… or https://docs.google.com/…"
          />
        </label>
      ) : (
        <label>
          <span>{s.embed_html_content}</span>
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
