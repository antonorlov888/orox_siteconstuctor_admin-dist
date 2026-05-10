import * as React from 'react';
import type { DocumentsBlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

// Stage 3b (BUG A): we no longer pre-mint stream tokens at render time.
// The viewer calls GET /sites/<slug>/documents/<id>/token on page load to
// get a fresh 60s token, then streams from /pdf-stream. The token map is
// kept as an optional prop for back-compat with older renderer CLIs, but
// is otherwise unused.
export type DocumentTokenMap = Record<string, { token: string; sid: string }>;

interface Props {
  block: DocumentsBlock;
  slug: string;
  tokens?: DocumentTokenMap;  // deprecated, kept for back-compat — ignored.
}

function formatSize(n?: number): string {
  if (!n || !isFinite(n)) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

// Stage 3b (BUG A): per-row link carries only the id + slug. The viewer
// mints a fresh token itself (see vms/pdf-viewer/viewer.html) so there is
// no 60s TTL race between render-time and first click.
export function Documents({ block, slug }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-documents ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-documents-inner">
        <h2>{pickLocale(block.title, lang, fallback)}</h2>
        <ul className="ff-documents-list">
          {block.rows.map((r) => {
            const params = new URLSearchParams();
            params.set('id', r.id);
            params.set('slug', slug);
            const viewerUrl = `/_pdf/viewer.html?${params.toString()}`;
            return (
              <li
                key={r.id}
                className="ff-document-row"
                data-document-id={r.id}
              >
                <a href={viewerUrl} rel="noopener">
                  <span className="ff-document-title">{pickLocale(r.title, lang, fallback)}</span>
                  {r.date ? <span className="ff-document-date"> {r.date}</span> : null}
                  {r.size ? <span className="ff-document-size"> {formatSize(r.size)}</span> : null}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
