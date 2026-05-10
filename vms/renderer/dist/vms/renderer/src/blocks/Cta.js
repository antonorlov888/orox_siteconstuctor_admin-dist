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
exports.Cta = Cta;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * Stage 3c — standalone Call-to-Action block. Distinct from the optional
 * `cta_slot` embedded in hero / activity / stats / team — this block owns
 * its own section with centered layout and optional heading + subheading.
 *
 * Button visual variant (primary / secondary / ghost) lives under
 * `button_style` so BlockBase.style (the inline padding/bg_color object)
 * doesn't collide.
 *
 * Stage 3d — heading, subheading, and label localise.
 */
function Cta({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const variant = block.button_style ?? 'primary';
    const size = block.button_size ?? 'md';
    const target = block.target ?? '_self';
    const rel = target === '_blank' ? 'noopener noreferrer' : undefined;
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    const subheading = (0, i18n_1.pickLocale)(block.subheading, lang, fallback);
    const label = (0, i18n_1.pickLocale)(block.label, lang, fallback);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-cta-block ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-cta-block-inner" },
            heading ? React.createElement("h2", { className: "ff-cta-block-heading" }, heading) : null,
            subheading ? (React.createElement("p", { className: "ff-cta-block-sub" }, subheading)) : null,
            React.createElement("div", { className: "ff-cta-block-row" },
                React.createElement("a", { className: `ff-cta-btn ff-cta-btn-${variant} ff-cta-btn-size-${size}`, href: block.url, target: target, rel: rel }, label)))));
}
//# sourceMappingURL=Cta.js.map