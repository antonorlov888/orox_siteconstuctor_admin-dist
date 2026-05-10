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
exports.Navigation = Navigation;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * Stage 3d — when the site declares `languages.length > 1`, emit a small
 * right-aligned list of language chips. Each chip is an `<a>` pointing at
 * the current page with `?lang=<code>` so visitors can switch without JS.
 *
 * The active language has an extra `.ff-nav-lang-active` class so themes
 * can style the current choice distinctly.
 */
function LanguageSwitcher({ languages, lang }) {
    if (languages.length <= 1)
        return null;
    return (React.createElement("ul", { className: "ff-nav-lang", "aria-label": "Language" }, languages.map((code) => {
        const label = code.toUpperCase();
        const isActive = code === lang;
        // Relative href keeps path (+hash) intact; only replaces the query
        // string so `/site/<slug>/?lang=<code>` resolves unambiguously from
        // any page on the site.
        const href = `?lang=${encodeURIComponent(code)}`;
        return (React.createElement("li", { key: code },
            React.createElement("a", { className: `ff-nav-lang-chip${isActive ? ' ff-nav-lang-active' : ''}`, href: href, hrefLang: code, "aria-current": isActive ? 'true' : undefined }, label)));
    })));
}
function Navigation({ block, assetUrl }) {
    const { lang, fallback, languages } = (0, i18n_1.useI18n)();
    const logo = assetUrl(block.logo_ref);
    const title = (0, i18n_1.pickLocale)(block.title, lang, fallback);
    return (React.createElement("nav", { id: block.anchor_id, className: `ff-block ff-navigation ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-nav-inner" },
            React.createElement("a", { className: "ff-nav-brand", href: "#top" },
                logo ? React.createElement("img", { src: logo, alt: title, className: "ff-nav-logo" }) : null,
                React.createElement("span", { className: "ff-nav-title" }, title)),
            React.createElement("ul", { className: "ff-nav-menu" }, block.menu.map((m, i) => (React.createElement("li", { key: i },
                React.createElement("a", { href: m.url ?? `#${m.anchor}` }, (0, i18n_1.pickLocale)(m.label, lang, fallback)))))),
            block.phone ? React.createElement("a", { className: "ff-nav-phone", href: `tel:${block.phone}` }, block.phone) : null,
            React.createElement(LanguageSwitcher, { languages: languages, lang: lang }))));
}
//# sourceMappingURL=Navigation.js.map