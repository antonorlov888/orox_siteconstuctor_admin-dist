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
exports.Contacts = Contacts;
const React = __importStar(require("react"));
const sanitize_1 = require("./sanitize");
const i18n_1 = require("../i18n");
function Contacts({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const address = (0, i18n_1.pickLocale)(block.address, lang, fallback);
    const hours = (0, i18n_1.pickLocale)(block.hours, lang, fallback);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-contacts ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-contacts-inner" },
            React.createElement("h2", null, "Contacts"),
            React.createElement("dl", { className: "ff-contacts-list" },
                address ? (React.createElement(React.Fragment, null,
                    React.createElement("dt", null, "Address"),
                    React.createElement("dd", null, address))) : null,
                block.phone ? (React.createElement(React.Fragment, null,
                    React.createElement("dt", null, "Phone"),
                    React.createElement("dd", null,
                        React.createElement("a", { href: `tel:${block.phone}` }, block.phone)))) : null,
                block.email ? (React.createElement(React.Fragment, null,
                    React.createElement("dt", null, "Email"),
                    React.createElement("dd", null,
                        React.createElement("a", { href: `mailto:${block.email}` }, block.email)))) : null,
                hours ? (React.createElement(React.Fragment, null,
                    React.createElement("dt", null, "Hours"),
                    React.createElement("dd", null, hours))) : null),
            block.map_embed ? (() => {
                // F-08: map_embed is accepted only if its iframe src matches the
                // Google/Yandex/OSM allowlist. Anything else renders empty.
                const safe = (0, sanitize_1.sanitizeMapEmbed)(block.map_embed);
                return safe ? (React.createElement("div", { className: "ff-contacts-map", dangerouslySetInnerHTML: { __html: safe } })) : null;
            })() : null)));
}
//# sourceMappingURL=Contacts.js.map