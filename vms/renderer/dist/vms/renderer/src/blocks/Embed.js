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
exports.Embed = Embed;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * Stage 3c — Custom Embed. Renders a sandboxed iframe in one of two modes:
 *
 *   - 'html' — `content` is raw HTML; rendered via `srcDoc`.
 *   - 'url'  — `content` is an external URL; rendered via `src`.
 *
 * `sandbox="allow-scripts"` is MANDATORY (Anton 2026-04-22). No same-origin
 * flag — the embed can't read or write the parent page's DOM, cookies, or
 * storage. This is the entire point: the admin can paste any widget
 * (Calendly, Google Sheet chart, YouTube, bespoke HTML) and the compliance
 * story is "it runs in a sandbox."
 *
 * If you ever feel like adding `allow-same-origin` to "fix" a widget that
 * needs to read the host page — don't. Widgets that require that aren't
 * supported. See §12.3 #7 in the product idea doc.
 *
 * Stage 3d — heading localises. `content` stays plain (see schema comment).
 */
// M-3: only https:// URLs are accepted in url-mode. javascript:, data:, file:,
// and other schemes can execute in a sandboxed iframe (or render privileged
// content) and bypass the compliance story. Authors still get to paste any
// http(s) widget; anything else renders as a visible placeholder instead of
// silently doing nothing.
function isAllowedEmbedUrl(raw) {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048)
        return false;
    let u;
    try {
        u = new URL(raw);
    }
    catch {
        return false;
    }
    return u.protocol === 'https:';
}
function Embed({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const height = block.height ?? 500;
    const width = block.width ?? '100%';
    const mode = block.mode;
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    const commonProps = {
        sandbox: 'allow-scripts',
        loading: 'lazy',
        referrerPolicy: 'no-referrer',
        style: {
            width,
            height: `${height}px`,
            border: 0,
            display: 'block',
        },
        // React's iframe title attribute; helps screen readers identify the
        // frame without leaking user content.
        title: heading || 'Embedded content',
    };
    const urlModeOk = mode === 'url' ? isAllowedEmbedUrl(block.content) : true;
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-embed ff-embed-mode-${mode} ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-embed-inner" },
            heading ? React.createElement("h2", null, heading) : null,
            React.createElement("div", { className: "ff-embed-frame" }, mode === 'url' ? (urlModeOk ? (React.createElement("iframe", { src: block.content, ...commonProps })) : (React.createElement("div", { className: "ff-embed-invalid", role: "note" }, "Embedded URL is not allowed (must be https)."))) : (React.createElement("iframe", { srcDoc: block.content, ...commonProps }))))));
}
//# sourceMappingURL=Embed.js.map