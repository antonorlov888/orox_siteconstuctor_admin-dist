import * as React from 'react';
import type { EmbedBlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: EmbedBlock }

/**
 * Stage 3c — Custom Embed. Renders a sandboxed iframe in one of two modes:
 *
 *   - 'html' — `content` is raw HTML; rendered via `srcDoc`.
 *   - 'url'  — `content` is an external URL; rendered via `src`.
 *
 * `sandbox="allow-scripts"` is MANDATORY (Anton 2026-04-22). No same-origin
 * flag — the embed can't read or write the parent page's DOM, cookies, or
 * storage. This is the entire point: the admin can paste any widget
 * (Calendly, Google Sheet chart, YouTube, bespoke HTML) and the compliance
 * story is "it runs in a sandbox."
 *
 * If you ever feel like adding `allow-same-origin` to "fix" a widget that
 * needs to read the host page — don't. Widgets that require that aren't
 * supported. See §12.3 #7 in the product idea doc.
 *
 * Stage 3d — heading localises. `content` stays plain (see schema comment).
 */
// M-3: only https:// URLs are accepted in url-mode. javascript:, data:, file:,
// and other schemes can execute in a sandboxed iframe (or render privileged
// content) and bypass the compliance story. Authors still get to paste any
// http(s) widget; anything else renders as a visible placeholder instead of
// silently doing nothing.
function isAllowedEmbedUrl(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  return u.protocol === 'https:';
}

export function Embed({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const height = block.height ?? 500;
  const width = block.width ?? '100%';
  const mode = block.mode;
  const heading = pickLocale(block.heading, lang, fallback);

  const commonProps = {
    sandbox: 'allow-scripts',
    loading: 'lazy' as const,
    referrerPolicy: 'no-referrer' as const,
    style: {
      width,
      height: `${height}px`,
      border: 0,
      display: 'block',
    },
    // React's iframe title attribute; helps screen readers identify the
    // frame without leaking user content.
    title: heading || 'Embedded content',
  };

  const urlModeOk = mode === 'url' ? isAllowedEmbedUrl(block.content) : true;

  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-embed ff-embed-mode-${mode} ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-embed-inner">
        {heading ? <h2>{heading}</h2> : null}
        <div className="ff-embed-frame">
          {mode === 'url' ? (
            urlModeOk ? (
              <iframe
                src={block.content}
                {...commonProps}
              />
            ) : (
              <div className="ff-embed-invalid" role="note">
                Embedded URL is not allowed (must be https).
              </div>
            )
          ) : (
            <iframe
              srcDoc={block.content}
              {...commonProps}
            />
          )}
        </div>
      </div>
    </section>
  );
}
