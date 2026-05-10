'use client';

import type { EmbedBlock, EmbedMode } from '@/types/blocks';
import { useLocalizedField } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

// v0.0.127 — domains known to forbid framing via X-Frame-Options or
// CSP frame-ancestors. Hand-curated. Not a security gate (the iframe
// still tries to load); just an editor hint so authors stop fighting
// invisible failures.
const FRAMING_BLOCKED_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'facebook.com',
  'www.facebook.com',
  'instagram.com',
  'www.instagram.com',
  'twitter.com',
  'www.twitter.com',
  'x.com',
  'www.x.com',
  'linkedin.com',
  'www.linkedin.com',
  'github.com',
  'www.github.com',
  'amazon.com',
  'www.amazon.com',
]);

function framingBlocked(rawUrl: string): boolean {
  if (!rawUrl) return false;
  let u: URL;
  try { u = new URL(rawUrl); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  return FRAMING_BLOCKED_HOSTS.has(u.hostname.toLowerCase());
}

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
          {/* v0.0.127 — known-bad-URL hint. Some hosts forbid framing via
              X-Frame-Options: DENY/SAMEORIGIN or CSP `frame-ancestors`,
              and a sandboxed iframe to those domains stays blank with no
              JS-detectable error. Surface the constraint here so authors
              don't waste time. */}
          {framingBlocked(block.content) && (
            <p
              className="dim small"
              style={{
                marginTop: 6,
                padding: '6px 10px',
                background: 'rgba(220,80,40,0.10)',
                borderLeft: '3px solid var(--err, #c84)',
                borderRadius: 4,
              }}
              dangerouslySetInnerHTML={{ __html: s.embed_framing_blocked_warning_html }}
            />
          )}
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
