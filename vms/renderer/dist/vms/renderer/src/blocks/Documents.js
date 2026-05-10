"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.Documents = Documents;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
function formatSize(n) {
    if (!n || !isFinite(n))
        return '';
    if (n < 1024)
        return `${n} B`;
    if (n < 1024 * 1024)
        return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
// Stage 3b (BUG A): per-row link carries only the id + slug. The viewer
// mints a fresh token itself (see vms/pdf-viewer/viewer.html) so there is
// no 60s TTL race between render-time and first click.
function Documents({ block, slug }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const anyAllowDownload = block.rows.some((r) => r.allow_download === true);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-documents ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-documents-inner" },
            React.createElement("h2", null, (0, i18n_1.pickLocale)(block.title, lang, fallback)),
            React.createElement("ul", { className: "ff-documents-list" }, block.rows.map((r) => {
                const params = new URLSearchParams();
                params.set('id', r.id);
                params.set('slug', slug);
                const viewerUrl = `/_pdf/viewer.html?${params.toString()}`;
                const allowDownload = r.allow_download === true;
                return (React.createElement("li", { key: r.id, className: "ff-document-row", "data-document-id": r.id, "data-allow-download": allowDownload ? 'true' : undefined },
                    React.createElement("a", { href: viewerUrl, rel: "noopener" },
                        React.createElement("span", { className: "ff-document-title" }, (0, i18n_1.pickLocale)(r.title, lang, fallback)),
                        r.date ? React.createElement("span", { className: "ff-document-date" },
                            " ",
                            r.date) : null,
                        r.size ? React.createElement("span", { className: "ff-document-size" },
                            " ",
                            formatSize(r.size)) : null),
                    allowDownload && (React.createElement("a", { href: `/sites/${slug}/documents/${r.id}/token?slug=${encodeURIComponent(slug)}`, className: "ff-document-download", "data-ff-doc-id": r.id, "data-ff-slug": slug, rel: "noopener" }, "\u2193"))));
            })),
            anyAllowDownload && (React.createElement("script", { dangerouslySetInnerHTML: { __html: buildDownloadScript() } })))));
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
function buildDownloadScript() {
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
//# sourceMappingURL=Documents.js.map