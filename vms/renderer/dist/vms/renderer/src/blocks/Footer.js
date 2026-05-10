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
exports.Footer = Footer;
const React = __importStar(require("react"));
const sanitize_1 = require("./sanitize");
const i18n_1 = require("../i18n");
function Footer({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    return (React.createElement("footer", { id: block.anchor_id, className: `ff-block ff-footer ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-footer-inner" }, [block.col1, block.col2, block.col3].map((c, i) => (React.createElement("div", { key: i, className: "ff-footer-col" },
            React.createElement("h3", null, (0, i18n_1.pickLocale)(c.heading, lang, fallback)),
            React.createElement("div", { className: "ff-rich-text", dangerouslySetInnerHTML: { __html: (0, sanitize_1.sanitizeRichText)((0, i18n_1.pickLocale)(c.rich_text, lang, fallback)) } })))))));
}
//# sourceMappingURL=Footer.js.map