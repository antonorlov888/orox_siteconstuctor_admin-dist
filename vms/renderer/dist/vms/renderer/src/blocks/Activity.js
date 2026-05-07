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
exports.Activity = Activity;
const React = __importStar(require("react"));
const sanitize_1 = require("./sanitize");
const CtaSlot_1 = require("./CtaSlot");
const i18n_1 = require("../i18n");
/**
 * Stage 3c — Text Section. Activity kept its schema `type` for back-compat,
 * but now carries:
 *   - variant: 'normal' | 'quote' | 'disclaimer' | 'callout'
 *   - layout:  'prose' | 'image-left' | 'image-right'
 *   - image_ref for image-* layouts
 *   - cta_slot (optional CTA button)
 *
 * Stage 3d — all text fields (heading, rich_text, each bullet) are
 * LocalizedText. Single-string configs keep rendering identically.
 */
function Activity({ block, assetUrl }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const variant = block.variant ?? 'normal';
    const layout = block.layout ?? 'prose';
    const img = layout === 'prose' ? undefined : assetUrl(block.image_ref);
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    const richText = (0, i18n_1.pickLocale)(block.rich_text, lang, fallback);
    const body = (React.createElement(React.Fragment, null,
        heading ? React.createElement("h2", null, heading) : null,
        variant === 'disclaimer' && (React.createElement("div", { className: "ff-activity-disclaimer-label" }, "DISCLAIMER")),
        React.createElement("div", { className: "ff-rich-text", dangerouslySetInnerHTML: { __html: (0, sanitize_1.sanitizeRichText)(richText) } }),
        block.bullets && block.bullets.length ? (React.createElement("ul", { className: "ff-activity-bullets" }, block.bullets.map((b, i) => React.createElement("li", { key: i }, (0, i18n_1.pickLocale)(b, lang, fallback))))) : null,
        block.cta_slot ? React.createElement(CtaSlot_1.CtaSlot, { slot: block.cta_slot }) : null));
    const classes = [
        'ff-block',
        'ff-activity',
        `ff-activity-variant-${variant}`,
        `ff-activity-layout-${layout}`,
        `ff-pad-${block.style.padding}`,
    ].join(' ');
    return (React.createElement("section", { id: block.anchor_id, className: classes, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined }, layout === 'prose' || !img ? (React.createElement("div", { className: "ff-activity-inner" }, body)) : (React.createElement("div", { className: "ff-activity-inner ff-activity-row" },
        React.createElement("div", { className: "ff-activity-text" }, body),
        React.createElement("div", { className: "ff-activity-image" },
            React.createElement("img", { src: img, alt: heading || '' }))))));
}
//# sourceMappingURL=Activity.js.map