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
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-documents ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-documents-inner" },
            React.createElement("h2", null, (0, i18n_1.pickLocale)(block.title, lang, fallback)),
            React.createElement("ul", { className: "ff-documents-list" }, block.rows.map((r) => {
                const params = new URLSearchParams();
                params.set('id', r.id);
                params.set('slug', slug);
                const viewerUrl = `/_pdf/viewer.html?${params.toString()}`;
                return (React.createElement("li", { key: r.id, className: "ff-document-row", "data-document-id": r.id },
                    React.createElement("a", { href: viewerUrl, rel: "noopener" },
                        React.createElement("span", { className: "ff-document-title" }, (0, i18n_1.pickLocale)(r.title, lang, fallback)),
                        r.date ? React.createElement("span", { className: "ff-document-date" },
                            " ",
                            r.date) : null,
                        r.size ? React.createElement("span", { className: "ff-document-size" },
                            " ",
                            formatSize(r.size)) : null)));
            })))));
}
//# sourceMappingURL=Documents.js.map