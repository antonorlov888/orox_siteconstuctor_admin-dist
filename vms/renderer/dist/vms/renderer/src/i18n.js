"use strict";
// Stage 3d — content i18n helpers used by every renderer block.
//
// `pickLocale` chooses the right branch of a LocalizedText. It's deliberately
// forgiving so existing sites (plain strings) keep rendering identically:
//
//   pickLocale('Hello', 'ru', 'en')       === 'Hello'      // plain string, unchanged
//   pickLocale({en:'Hi', ru:'Привет'}, 'ru', 'en') === 'Привет'
//   pickLocale({en:'Hi'}, 'ru', 'en')     === 'Hi'         // fallback to default
//   pickLocale({}, 'ru', 'en')            === ''
//   pickLocale(undefined, 'ru', 'en')     === ''
//
// Anything that isn't a string or a plain object reduces to empty string.
// Renderer callers always get a string out, never an object.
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
exports.I18nContext = void 0;
exports.useI18n = useI18n;
exports.pickLocale = pickLocale;
exports.pickLocaleRaw = pickLocaleRaw;
exports.resolveLanguages = resolveLanguages;
const React = __importStar(require("react"));
exports.I18nContext = React.createContext({
    lang: 'en',
    fallback: 'en',
    languages: ['en'],
});
function useI18n() {
    return React.useContext(exports.I18nContext);
}
/**
 * Decode the five HTML entities admin authoring surfaces can accidentally
 * round-trip into a stored value (`&amp;`, `&lt;`, `&gt;`, `&quot;`,
 * `&#39;`/`&apos;`). React + JSX always re-encodes on emit, so a stored
 * string of `Office &amp; Events` would otherwise reach the browser as
 * literal `Office &amp; Events`. Decoding once before render is symmetric:
 * a clean string is unaffected (no entities present), and a pre-encoded
 * string drops back to its plain form before React encodes it exactly once.
 *
 * Order matters — `&amp;` must be decoded LAST so we don't double-decode
 * a stored sequence like `&amp;lt;` (which an author may have typed
 * deliberately to mean "the literal characters &lt;").
 */
function decodeBasicEntitiesOnce(s) {
    if (!s || s.indexOf('&') === -1)
        return s;
    return s
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&');
}
function pickLocale(field, lang, fallback) {
    const raw = pickLocaleRaw(field, lang, fallback);
    return decodeBasicEntitiesOnce(raw);
}
/** Untransformed pick — exported for the rare case where the caller needs
 *  the stored string verbatim (e.g. dumping into a JSON manifest that will
 *  be re-parsed by another tool). Render paths should always use
 *  `pickLocale` so React's auto-encode stays balanced. */
function pickLocaleRaw(field, lang, fallback) {
    if (field == null)
        return '';
    if (typeof field === 'string')
        return field;
    if (typeof field !== 'object')
        return '';
    const map = field;
    const direct = map[lang];
    if (typeof direct === 'string' && direct.length > 0)
        return direct;
    const fb = map[fallback];
    if (typeof fb === 'string' && fb.length > 0)
        return fb;
    for (const v of Object.values(map)) {
        if (typeof v === 'string' && v.length > 0)
            return v;
    }
    return '';
}
/**
 * Resolve which BCP-47 codes this site is authored in and which is the
 * default. Returns sensible defaults for legacy configs (no `languages`
 * field) so the renderer can always ask a concrete (lang, fallback) pair.
 *
 *   - `languages` empty / absent → ['en']
 *   - `default_language` absent   → first entry, or 'en'
 */
function resolveLanguages(config) {
    const langs = Array.isArray(config.languages) ? config.languages.filter((l) => typeof l === 'string' && l.length > 0) : [];
    if (langs.length === 0) {
        const single = typeof config.default_language === 'string' && config.default_language.length > 0 ? config.default_language : 'en';
        return { languages: [single], defaultLanguage: single };
    }
    const def = typeof config.default_language === 'string' && langs.includes(config.default_language) ? config.default_language : langs[0];
    return { languages: langs, defaultLanguage: def };
}
//# sourceMappingURL=i18n.js.map