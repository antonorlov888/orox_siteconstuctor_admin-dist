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
exports.Accordion = Accordion;
const React = __importStar(require("react"));
const sanitize_1 = require("./sanitize");
const i18n_1 = require("../i18n");
// Static HTML <details>/<summary> — no JS required, keyboard-accessible.
//
// v0.4.1 §12.3 — optional grid layout. The items wrapper gets an
// `ff-accordion-layout-*` class so styles.ts can apply a CSS grid with
// `repeat(N, minmax(0, 1fr))`. Mobile (<=720px) always collapses to a
// single column via the same stylesheet. `layout` absent or 'list' renders
// the original stacked list unchanged.
function Accordion({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const layout = block.layout ?? 'list';
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-accordion ff-accordion-layout-${layout} ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-accordion-inner" },
            React.createElement("h2", null, (0, i18n_1.pickLocale)(block.title, lang, fallback)),
            React.createElement("div", { className: "ff-accordion-items" }, block.items.map((it, i) => (React.createElement("details", { key: i, className: "ff-accordion-item" },
                React.createElement("summary", null, (0, i18n_1.pickLocale)(it.question, lang, fallback)),
                React.createElement("div", { className: "ff-rich-text", dangerouslySetInnerHTML: { __html: (0, sanitize_1.sanitizeRichText)((0, i18n_1.pickLocale)(it.answer, lang, fallback)) } }))))))));
}
//# sourceMappingURL=Accordion.js.map