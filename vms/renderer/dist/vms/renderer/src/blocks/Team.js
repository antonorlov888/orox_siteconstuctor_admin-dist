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
exports.Team = Team;
const React = __importStar(require("react"));
const CtaSlot_1 = require("./CtaSlot");
const i18n_1 = require("../i18n");
/**
 * Stage 3c — People Grid. Responsive grid of cards (default 3 columns). Each
 * card: circular photo, name, title, short bio, optional email + LinkedIn
 * chips. Everything is static HTML — no JS needed.
 *
 * Stage 3d — heading, name, title, and bio localise.
 */
function Team({ block, assetUrl }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const cols = block.columns ?? 3;
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-team ff-team-cols-${cols} ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-team-inner" },
            heading ? React.createElement("h2", null, heading) : null,
            React.createElement("div", { className: "ff-team-grid" }, block.items.map((m, i) => {
                const photo = assetUrl(m.photo_ref);
                const name = (0, i18n_1.pickLocale)(m.name, lang, fallback);
                const title = (0, i18n_1.pickLocale)(m.title, lang, fallback);
                const bio = (0, i18n_1.pickLocale)(m.bio, lang, fallback);
                return (React.createElement("div", { key: i, className: "ff-team-card" },
                    React.createElement("div", { className: "ff-team-photo" }, photo ? (React.createElement("img", { src: photo, alt: name })) : (React.createElement("div", { className: "ff-team-photo-placeholder", "aria-hidden": "true" }, (name || '?').slice(0, 1).toUpperCase()))),
                    React.createElement("div", { className: "ff-team-name" }, name),
                    React.createElement("div", { className: "ff-team-title" }, title),
                    bio ? React.createElement("p", { className: "ff-team-bio" }, bio) : null,
                    (m.linkedin_url || m.email) && (React.createElement("div", { className: "ff-team-links" },
                        m.linkedin_url ? (React.createElement("a", { className: "ff-team-chip", href: m.linkedin_url, target: "_blank", rel: "noopener noreferrer", title: `${name} on LinkedIn` }, "in")) : null,
                        m.email ? (React.createElement("a", { className: "ff-team-chip", href: `mailto:${m.email}`, title: `Email ${name}` }, "\u2709")) : null))));
            })),
            block.cta_slot ? React.createElement(CtaSlot_1.CtaSlot, { slot: block.cta_slot }) : null)));
}
//# sourceMappingURL=Team.js.map