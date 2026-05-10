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
exports.CtaSlot = CtaSlot;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * Stage 3c — the optional CTA button that lives below a hero / text section /
 * stats / team block. Styled via `.ff-cta-slot` + a style modifier class so
 * the site-level theme (primary / secondary colours) drives the look.
 *
 * Distinct from the standalone `CtaBlock` which renders a full centered
 * button row as its own section.
 *
 * Stage 3d — label is localisable.
 */
function CtaSlot({ slot }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    if (!slot || !slot.url)
        return null;
    const label = (0, i18n_1.pickLocale)(slot.label, lang, fallback);
    if (!label)
        return null;
    const style = slot.style ?? 'primary';
    return (React.createElement("div", { className: "ff-cta-slot" },
        React.createElement("a", { className: `ff-cta-btn ff-cta-btn-${style}`, href: slot.url, rel: "noopener noreferrer" }, label)));
}
//# sourceMappingURL=CtaSlot.js.map