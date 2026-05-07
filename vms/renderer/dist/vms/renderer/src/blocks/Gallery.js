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
exports.Gallery = Gallery;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * Stage 3c — Image Gallery. Layout modes:
 *   - 'single'  — one large image
 *   - 'grid-2' / 'grid-3' / 'grid-4' — N-column responsive grid
 *
 * Lightbox uses the CSS `:target` anchor trick — no JS dependency. Clicking a
 * thumbnail navigates to `#ff-gallery-<blockId>-<i>`; the lightbox overlay
 * for that anchor becomes visible; clicking the backdrop (which links to
 * `#top`) closes it. This means no external JS bundle, which fits the
 * renderer's static-HTML design.
 *
 * Stage 3d — heading, alt text, and caption localise.
 */
function Gallery({ block, assetUrl }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const layout = block.layout ?? 'grid-3';
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-gallery ff-gallery-${layout} ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-gallery-inner" },
            heading ? React.createElement("h2", null, heading) : null,
            React.createElement("div", { className: "ff-gallery-grid" }, block.items.map((item, i) => {
                const src = assetUrl(item.ref);
                if (!src)
                    return null;
                const lightboxId = `ff-gallery-${block.id}-${i}`;
                const alt = (0, i18n_1.pickLocale)(item.alt, lang, fallback);
                const caption = (0, i18n_1.pickLocale)(item.caption, lang, fallback);
                return (React.createElement("figure", { key: i, className: "ff-gallery-item" },
                    React.createElement("a", { href: `#${lightboxId}`, className: "ff-gallery-thumb-link" },
                        React.createElement("img", { src: src, alt: alt, loading: "lazy" })),
                    caption ? (React.createElement("figcaption", { className: "ff-gallery-caption" }, caption)) : null,
                    React.createElement("div", { className: "ff-gallery-lightbox", id: lightboxId },
                        React.createElement("a", { className: "ff-gallery-lightbox-backdrop", href: "#top", "aria-label": "Close image" }),
                        React.createElement("div", { className: "ff-gallery-lightbox-body" },
                            React.createElement("img", { src: src, alt: alt }),
                            caption ? (React.createElement("div", { className: "ff-gallery-lightbox-caption" }, caption)) : null,
                            React.createElement("a", { className: "ff-gallery-lightbox-close", href: "#top", "aria-label": "Close" }, "\u00D7")))));
            })))));
}
//# sourceMappingURL=Gallery.js.map