'use client';

import type { AnyBlock, LocalizedText, SiteConfig } from '@/types/blocks';
import type { BlockEditorStrings } from './index';
import { getBlockTypeMeta, blockLabel } from './index';

/**
 * Stage 3b (§12.2): site-wide Review / Issues panel.
 *
 * Walks the current SiteConfig looking for empty required fields and
 * structural warnings, and surfaces them as a clickable list so the user
 * can jump straight to the offending block instead of reading every card.
 *
 * NEVER mutates config — this is a read-only analysis component.
 *
 * Stage 3d — text fields widened to LocalizedText. A field is "empty" only
 * when it has no text in ANY declared language — a missing translation for
 * a non-default language isn't an error (the renderer falls back). The
 * canonical "what's missing?" question is "does this site have any text
 * here at all?"; translation completeness gets its own (future) tab.
 */

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  blockId: string;
  blockType: AnyBlock['type'];
  severity: Severity;
  message: string;
}

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

/**
 * Pull the most-likely-visible string out of a LocalizedText. Plain string
 * returns itself; objects return their first non-empty value. For the
 * "required field missing" check this means "missing in every language".
 */
function resolveAny(field: LocalizedText | undefined | null): string {
  if (field == null) return '';
  if (typeof field === 'string') return field;
  if (typeof field !== 'object') return '';
  for (const v of Object.values(field as Record<string, unknown>)) {
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return '';
}

/**
 * Strip a rich-text HTML string down to visible text. Used to test whether
 * a rich_text field is actually populated vs. just carrying empty tags.
 */
function richTextIsEmpty(html: LocalizedText | undefined): boolean {
  const resolved = resolveAny(html);
  if (!resolved) return true;
  const stripped = resolved.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
  return stripped.length === 0;
}

function emptyStr(s: LocalizedText | string | undefined): boolean {
  if (typeof s === 'string' || s == null) {
    return !s || s.trim().length === 0;
  }
  return resolveAny(s).trim().length === 0;
}

/**
 * Main validator. Deterministic — given the same SiteConfig, always
 * returns the same Issue[] in the same order. Callers should memoise on
 * `config` to avoid rechecking every React re-render.
 */
export function validateSiteConfig(config: SiteConfig): Issue[] {
  const out: Issue[] = [];
  for (const block of config.blocks) {
    const push = (severity: Severity, message: string): void => {
      out.push({ blockId: block.id, blockType: block.type, severity, message });
    };

    // Informational — hidden blocks are intentional but worth surfacing.
    if (block.visible === false) {
      push('info', 'Hidden from the live site.');
    }

    switch (block.type) {
      case 'navigation': {
        if (block.menu.length === 0) push('error', 'Top Bar has no menu items.');
        for (let i = 0; i < block.menu.length; i++) {
          const m = block.menu[i];
          if (emptyStr(m.label) || emptyStr(m.anchor)) {
            push('error', `Menu item #${i + 1}: label or anchor is empty.`);
          }
        }
        break;
      }
      case 'hero': {
        if (emptyStr(block.title)) push('error', 'Banner is missing a title.');
        // Stage 3c: hero gained an optional CTA slot; warn when it's
        // half-configured so the user knows the button won't render.
        if (block.cta_slot && (emptyStr(block.cta_slot.label) || emptyStr(block.cta_slot.url))) {
          push('warning', 'Banner CTA is missing a label or URL — the button will not render.');
        }
        break;
      }
      case 'text_image': {
        if (emptyStr(block.heading) && richTextIsEmpty(block.rich_text)) {
          push('error', 'Text with Image is completely empty (no heading, no body).');
        } else if (emptyStr(block.heading)) {
          push('warning', 'Text with Image has no heading.');
        } else if (richTextIsEmpty(block.rich_text)) {
          push('warning', 'Text with Image has no body text.');
        }
        break;
      }
      case 'documents': {
        if (block.rows.length === 0) push('error', 'Document List has zero files.');
        for (let i = 0; i < block.rows.length; i++) {
          const r = block.rows[i];
          if (emptyStr(r.title)) push('warning', `Document #${i + 1}: missing title.`);
          if (emptyStr(r.file_ref)) push('error', `Document #${i + 1}: file has not been uploaded yet.`);
        }
        break;
      }
      case 'footer': {
        const cols = [block.col1, block.col2, block.col3];
        const allEmpty = cols.every((c) => emptyStr(c.heading) && richTextIsEmpty(c.rich_text));
        if (allEmpty) push('warning', 'Footer is completely empty.');
        break;
      }
      case 'activity': {
        if (emptyStr(block.heading) && richTextIsEmpty(block.rich_text) && block.bullets.length === 0) {
          push('error', 'Text Section has no content (no heading, body, or bullets).');
        } else if (richTextIsEmpty(block.rich_text) && block.bullets.length === 0) {
          push('warning', 'Text Section has a heading but no body text or bullets.');
        }
        // Stage 3c: image-left / image-right layouts without an image_ref
        // would render as bare prose — flag so the author notices.
        const layout = block.layout ?? 'prose';
        if (layout !== 'prose' && emptyStr(block.image_ref)) {
          push('warning', `Text Section layout is "${layout}" but no image is set.`);
        }
        if (block.cta_slot && (emptyStr(block.cta_slot.label) || emptyStr(block.cta_slot.url))) {
          push('warning', 'Text Section CTA is missing a label or URL — the button will not render.');
        }
        break;
      }
      case 'news': {
        if (block.rows.length === 0) push('error', 'Timestamped List has zero items.');
        for (let i = 0; i < block.rows.length; i++) {
          const r = block.rows[i];
          if (emptyStr(r.summary)) push('warning', `Item #${i + 1}: missing summary.`);
          if (emptyStr(r.date)) push('warning', `Item #${i + 1}: missing date.`);
        }
        break;
      }
      case 'contacts': {
        const hasAny = !emptyStr(block.email) || !emptyStr(block.phone) || !emptyStr(block.address);
        if (!hasAny) push('error', 'Contact Card has no email, phone, or address.');
        break;
      }
      case 'accordion': {
        if (block.items.length === 0) push('error', 'Collapsible List has zero items.');
        for (let i = 0; i < block.items.length; i++) {
          const it = block.items[i];
          if (emptyStr(it.question)) push('warning', `Item #${i + 1}: missing question / heading.`);
          if (richTextIsEmpty(it.answer)) push('warning', `Item #${i + 1}: missing answer / body.`);
        }
        break;
      }
      case 'table': {
        if (block.columns.length === 0) push('error', 'Data Table has no columns.');
        if (block.rows.length === 0) push('error', 'Data Table has zero rows.');
        break;
      }
      case 'divider': {
        // No required fields — a spacer is inherently content-free.
        break;
      }
      // ---- Stage 3c blocks ----
      case 'stats': {
        if (block.items.length === 0) push('error', 'Metric Tiles has zero tiles.');
        for (let i = 0; i < block.items.length; i++) {
          const it = block.items[i];
          if (emptyStr(it.value)) push('warning', `Tile #${i + 1}: missing value.`);
          if (emptyStr(it.label)) push('warning', `Tile #${i + 1}: missing label.`);
        }
        if (block.cta_slot && (emptyStr(block.cta_slot.label) || emptyStr(block.cta_slot.url))) {
          push('warning', 'Metric Tiles CTA is missing a label or URL.');
        }
        break;
      }
      case 'team': {
        if (block.items.length === 0) push('error', 'People Grid has zero entries.');
        for (let i = 0; i < block.items.length; i++) {
          const m = block.items[i];
          if (emptyStr(m.name)) push('warning', `Person #${i + 1}: missing name.`);
          if (emptyStr(m.title)) push('warning', `Person #${i + 1}: missing title.`);
        }
        if (block.cta_slot && (emptyStr(block.cta_slot.label) || emptyStr(block.cta_slot.url))) {
          push('warning', 'People Grid CTA is missing a label or URL.');
        }
        break;
      }
      case 'gallery': {
        if (block.items.length === 0) push('error', 'Image Gallery has zero images.');
        for (let i = 0; i < block.items.length; i++) {
          if (emptyStr(block.items[i].ref)) {
            push('error', `Image #${i + 1}: file has not been uploaded yet.`);
          }
        }
        break;
      }
      case 'logos': {
        if (block.items.length === 0) push('error', 'Logo / Trust Bar has zero logos.');
        for (let i = 0; i < block.items.length; i++) {
          const it = block.items[i];
          if (emptyStr(it.ref)) push('error', `Logo #${i + 1}: image has not been uploaded yet.`);
          if (emptyStr(it.alt)) push('warning', `Logo #${i + 1}: missing alt text (accessibility).`);
        }
        break;
      }
      case 'cta': {
        if (emptyStr(block.label)) push('error', 'Call-to-Action button has no label.');
        if (emptyStr(block.url))   push('error', 'Call-to-Action button has no URL.');
        break;
      }
      case 'schedule': {
        if (block.items.length === 0) push('error', 'Event Schedule has zero events.');
        for (let i = 0; i < block.items.length; i++) {
          const it = block.items[i];
          if (emptyStr(it.name)) push('warning', `Event #${i + 1}: missing name.`);
          if (emptyStr(it.datetime) || isNaN(new Date(it.datetime).getTime())) {
            push('error', `Event #${i + 1}: invalid or missing date/time.`);
          }
        }
        break;
      }
      case 'embed': {
        if (emptyStr(block.content)) push('error', 'Custom Embed has empty content.');
        if (block.mode === 'url' && !emptyStr(block.content)) {
          try {
            const u = new URL(block.content);
            if (u.protocol !== 'https:' && u.protocol !== 'http:') {
              push('warning', 'Custom Embed URL should use http(s).');
            }
          } catch {
            push('error', 'Custom Embed URL is not a valid URL.');
          }
        }
        break;
      }
    }
  }

  // Stable sort by (severity, then order in blocks array already preserved).
  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

function severityColor(severity: Severity, strings?: BlockEditorStrings): { bg: string; fg: string; border: string; label: string } {
  switch (severity) {
    case 'error':
      return { bg: '#3b1010', fg: '#ffd9d9', border: '#7b2020', label: strings?.issues_severity_error ?? 'ERROR' };
    case 'warning':
      return { bg: '#3b2d10', fg: '#ffe3a8', border: '#7b5b20', label: strings?.issues_severity_warn ?? 'WARN' };
    case 'info':
      return { bg: '#10263b', fg: '#bcdcff', border: '#2d5a8a', label: strings?.issues_severity_info ?? 'INFO' };
  }
}

export default function IssuesPanel({
  issues,
  onJumpToBlock,
  strings,
}: {
  issues: Issue[];
  onJumpToBlock: (blockId: string) => void;
  strings: BlockEditorStrings;
}) {
  const s = strings;
  const meta = getBlockTypeMeta(s);
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const infos = issues.filter((i) => i.severity === 'info');

  if (issues.length === 0) {
    return (
      <div className="card">
        <h2 style={{ margin: 0 }}>{s.issues_title}</h2>
        <p className="ok small" style={{ marginTop: 8 }}>
          {s.issues_no_issues}
        </p>
      </div>
    );
  }

  const errorWord = errors.length === 1 ? s.issues_summary_errors_one : s.issues_summary_errors_other;
  const warnWord = warnings.length === 1 ? s.issues_summary_warnings_one : s.issues_summary_warnings_other;

  return (
    <div className="card">
      <div className="row">
        <h2 style={{ margin: 0 }}>{s.issues_title}</h2>
        <div className="spacer" />
        <span className="dim small">
          {errors.length} {errorWord} ·
          {' '}{warnings.length} {warnWord} ·
          {' '}{infos.length} {s.issues_summary_info}
        </span>
      </div>
      <p className="dim small" style={{ marginTop: 4 }}>
        {s.issues_click_to_jump}
      </p>
      <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
        {issues.map((issue, idx) => {
          const sev = severityColor(issue.severity, s);
          const blockMeta = meta[issue.blockType];
          return (
            <li
              key={`${issue.blockId}-${idx}`}
              style={{
                marginBottom: 6,
                borderRadius: 6,
                border: `1px solid var(--border)`,
                background: 'var(--bg-elev-2)',
                overflow: 'hidden',
              }}
            >
              <button
                type="button"
                onClick={() => onJumpToBlock(issue.blockId)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  width: '100%',
                  padding: '10px 12px',
                  background: 'transparent',
                  color: 'var(--fg)',
                  border: 0,
                  textAlign: 'left',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 'inherit',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    width: 56,
                    justifyContent: 'center',
                    padding: '2px 6px',
                    borderRadius: 4,
                    background: sev.bg,
                    color: sev.fg,
                    border: `1px solid ${sev.border}`,
                    fontSize: '.68rem',
                    fontWeight: 700,
                    letterSpacing: '.05em',
                  }}
                >
                  {sev.label}
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    width: 24,
                    justifyContent: 'center',
                    fontSize: '1em',
                  }}
                  aria-hidden="true"
                >
                  {blockMeta.icon}
                </span>
                <span style={{ fontWeight: 600, minWidth: 140 }}>
                  {blockLabel(issue.blockType, s)}
                </span>
                <span className="dim" style={{ flex: 1 }}>
                  {issue.message}
                </span>
                <span className="dim small mono" aria-hidden="true">→</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
