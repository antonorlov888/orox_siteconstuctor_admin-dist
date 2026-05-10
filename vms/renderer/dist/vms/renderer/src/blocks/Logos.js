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
exports.Logos = Logos;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * Stage 3c — Logo / Trust Bar. Horizontal row of small logos, optional
 * caption under each. Grayscale by default, full-colour on hover. Each logo
 * may link out via `link_url`.
 *
 * Stage 3d — heading, alt, and caption localise.
 */
function Logos({ block, assetUrl }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-logos ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-logos-inner" },
            heading ? React.createElement("h2", null, heading) : null,
            React.createElement("div", { className: "ff-logos-row" }, block.items.map((item, i) => {
                const src = assetUrl(item.ref);
                if (!src)
                    return null;
                const alt = (0, i18n_1.pickLocale)(item.alt, lang, fallback);
                const caption = (0, i18n_1.pickLocale)(item.caption, lang, fallback);
                const inner = (React.createElement(React.Fragment, null,
                    React.createElement("img", { src: src, alt: alt }),
                    caption ? (React.createElement("span", { className: "ff-logos-caption" }, caption)) : null));
                return (React.createElement("div", { key: i, className: "ff-logos-item" }, item.link_url ? (React.createElement("a", { className: "ff-logos-link", href: item.link_url, target: "_blank", rel: "noopener noreferrer" }, inner)) : (inner)));
            })))));
}
//# sourceMappingURL=Logos.js.map