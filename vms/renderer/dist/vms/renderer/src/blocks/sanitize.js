"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeRichText = sanitizeRichText;
exports.isAllowedMapEmbedSrc = isAllowedMapEmbedSrc;
exports.sanitizeMapEmbed = sanitizeMapEmbed;
const isomorphic_dompurify_1 = __importDefault(require("isomorphic-dompurify"));
/**
 * F-08 — sanitize admin-provided rich_text strings before they hit
 * dangerouslySetInnerHTML. Allowlist is intentionally tiny: only inline
 * formatting plus anchor tags with a rel/target that we rewrite.
 *
 * Stage 3a (UX 9): the admin gained a minimal WYSIWYG that produces
 * <strong>/<em>/<u>/<font color="..."> (execCommand writes <font>, not
 * <span style>, on most browsers; Chrome switched to <span style> for
 * foreColor in some versions). Both surfaces are accepted here; the
 * `style` attribute is whitelisted via a post-sanitize pass that keeps only
 * `color: #rrggbb` / `color: #rgb` — any other style declaration is
 * stripped so we don't widen the attack surface.
 *
 * Any tag outside this list is stripped. <script>, <style>, event handlers,
 * data:/javascript: URIs are all rejected by DOMPurify's default sanitizer.
 */
// DOMPurify.sanitize's Config type declares ALLOWED_TAGS/ALLOWED_ATTR as
// mutable string[]; the readonly tuples produced by inline string literals
// don't widen to that, so we explicitly type as string[] here.
const RICH_TEXT_CONFIG = {
    ALLOWED_TAGS: ['b', 'strong', 'i', 'em', 'u', 'a', 'ul', 'ol', 'li', 'p', 'br', 'span', 'font'],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'color', 'style'],
};
// Narrow color allow-list: only #rgb or #rrggbb hex, or a handful of named
// colors we might emit ourselves ("inherit" is execCommand's way of saying
// "clear colour"; if users see it in saved HTML they're happy).
const COLOR_VALUE_RE = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|inherit)$/;
// Register a DOMPurify hook once per process to enforce the color-only
// style invariant. The hook runs on every sanitize() call site-wide, which
// is fine because the wider renderer only calls sanitize for rich_text and
// map_embed (map_embed doesn't carry colour; the style attr allowed there
// by the map-embed config is width/height iframe sizing, which this hook
// also passes through unchanged because only `color` declarations are
// kept and the pass-through happens via the ALLOWED_ATTR on that config).
//
// We register the hook at module load. Module-load ordering is stable in
// Node / Next and in the browser because isomorphic-dompurify exports a
// singleton factory.
// Tags where we enforce `style` => `color: <hex>` only. Other tags (notably
// <iframe> inside map embeds) keep their style attr untouched.
const STYLE_COLOR_ONLY_TAGS = new Set(['span', 'font', 'strong', 'em', 'b', 'i', 'u', 'a', 'p', 'li']);
isomorphic_dompurify_1.default.addHook('uponSanitizeAttribute', (node, data) => {
    const tag = (node.nodeName || '').toLowerCase();
    if (data.attrName === 'style' && STYLE_COLOR_ONLY_TAGS.has(tag)) {
        // Keep only `color: <hex>` declarations on inline-formatting tags.
        const declarations = (data.attrValue ?? '').split(';');
        const kept = [];
        for (const decl of declarations) {
            const m = /^\s*([a-zA-Z-]+)\s*:\s*([^;]+?)\s*$/.exec(decl);
            if (!m)
                continue;
            const prop = m[1].toLowerCase();
            const val = m[2].trim();
            if (prop !== 'color')
                continue;
            if (!COLOR_VALUE_RE.test(val))
                continue;
            kept.push(`color: ${val}`);
        }
        if (kept.length === 0) {
            data.keepAttr = false;
            data.attrValue = '';
        }
        else {
            data.attrValue = kept.join('; ');
        }
    }
    else if (data.attrName === 'color') {
        // Legacy <font color="…"> — accept only hex values.
        if (!COLOR_VALUE_RE.test(data.attrValue ?? '')) {
            data.keepAttr = false;
            data.attrValue = '';
        }
    }
});
function sanitizeRichText(html) {
    if (!html)
        return '';
    return isomorphic_dompurify_1.default.sanitize(html, RICH_TEXT_CONFIG);
}
/**
 * F-08 — map_embed must be a Google / Yandex / OSM iframe. We accept the raw
 * iframe HTML from the admin (the author pastes "Embed" HTML) but keep only
 * the `src` attribute AND require that src start with one of the provider
 * allowlist prefixes below. Anything else is dropped.
 *
 * The authoritative allowlist is mirrored in admin on save (see
 * admin/src/app/api/sites/... as of F-08) so a mutation that reached this
 * renderer has already been validated once — defense in depth.
 */
const MAP_EMBED_ALLOWED_PREFIXES = [
    'https://www.google.com/maps/embed',
    'https://maps.google.com/maps',
    'https://yandex.com/map-widget/',
    'https://yandex.ru/map-widget/',
    'https://www.openstreetmap.org/export/embed.html',
];
function isAllowedMapEmbedSrc(src) {
    if (typeof src !== 'string' || src.length > 2048)
        return false;
    return MAP_EMBED_ALLOWED_PREFIXES.some((p) => src.startsWith(p));
}
function sanitizeMapEmbed(html) {
    if (!html)
        return '';
    // Run through DOMPurify restricted to <iframe> with a handful of safe attrs.
    const cleaned = isomorphic_dompurify_1.default.sanitize(html, {
        ALLOWED_TAGS: ['iframe'],
        ALLOWED_ATTR: ['src', 'width', 'height', 'style', 'loading', 'allow', 'allowfullscreen', 'referrerpolicy', 'title'],
        ADD_ATTR: ['allowfullscreen'],
    });
    // Extract src; reject if not in the provider allowlist.
    const m = /<iframe\b[^>]*\bsrc="([^"]+)"/i.exec(cleaned);
    if (!m)
        return '';
    if (!isAllowedMapEmbedSrc(m[1]))
        return '';
    return cleaned;
}
//# sourceMappingURL=sanitize.js.map