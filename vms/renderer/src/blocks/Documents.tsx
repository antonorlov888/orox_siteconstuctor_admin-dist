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
  const anyAllowDownload = block.rows.some((r) => r.allow_download === true);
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
            const allowDownload = r.allow_download === true;
            return (
              <li
                key={r.id}
                className="ff-document-row"
                data-document-id={r.id}
                data-allow-download={allowDownload ? 'true' : undefined}
              >
                <a href={viewerUrl} rel="noopener">
                  <span className="ff-document-title">{pickLocale(r.title, lang, fallback)}</span>
                  {r.date ? <span className="ff-document-date"> {r.date}</span> : null}
                  {r.size ? <span className="ff-document-size"> {formatSize(r.size)}</span> : null}
                </a>
                {/* v0.0.118 — when the operator opted into per-row
                    allow_download, render a sibling download link that
                    mints a fresh stream token and triggers the browser's
                    save dialog. The host's /pdf-stream now sends
                    Content-Disposition: attachment for these rows. */}
                {allowDownload && (
                  <a
                    href={`/sites/${slug}/documents/${r.id}/token?slug=${encodeURIComponent(slug)}`}
                    className="ff-document-download"
                    data-ff-doc-id={r.id}
                    data-ff-slug={slug}
                    rel="noopener"
                  >
                    ↓
                  </a>
                )}
              </li>
            );
          })}
        </ul>
        {anyAllowDownload && (
          <script dangerouslySetInnerHTML={{ __html: buildDownloadScript() }} />
        )}
      </div>
    </section>
  );
}

/**
 * v0.0.118 — small inline script. On click of a download link:
 *  1. Fetches GET /sites/<slug>/documents/<id>/token to mint a fresh
 *     60-second stream token (the same flow the viewer uses).
 *  2. Sets window.location to /pdf-stream?t=<tok>&id=<id>&slug=<slug>.
 *     The host returns Content-Disposition: attachment for rows
 *     where allow_download is set, so the browser saves the file
 *     instead of navigating away from the page.
 *
 * Falls back gracefully when fetch fails — the operator-facing tooltip
 * already explains the trade-off.
 */
function buildDownloadScript(): string {
  return `
(function () {
  function bind() {
    var links = document.querySelectorAll('a.ff-document-download[data-ff-doc-id]');
    links.forEach(function (a) {
      a.addEventListener('click', function (ev) {
        ev.preventDefault();
        var docId = a.getAttribute('data-ff-doc-id');
        var slug  = a.getAttribute('data-ff-slug');
        if (!docId || !slug) return;
        var tokenUrl = '/sites/' + encodeURIComponent(slug) + '/documents/' + encodeURIComponent(docId) + '/token?slug=' + encodeURIComponent(slug);
        fetch(tokenUrl, { credentials: 'same-origin' })
          .then(function (r) { return r && r.ok ? r.json() : null; })
          .then(function (j) {
            if (!j || !j.t) {
              alert('Download is not available for this document.');
              return;
            }
            var stream = '/pdf-stream?t=' + encodeURIComponent(j.t) + '&id=' + encodeURIComponent(docId) + '&slug=' + encodeURIComponent(slug);
            window.location.href = stream;
          })
          .catch(function () { alert('Download is not available for this document.'); });
      });
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();
`.trim();
}
