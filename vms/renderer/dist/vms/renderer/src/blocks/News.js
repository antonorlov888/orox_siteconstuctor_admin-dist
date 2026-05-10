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
exports.News = News;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
// v0.4.1 §12.3 — optional grouping by year / quarter / month.
// When `group_by` is absent or 'none', the renderer emits the original flat
// list (unchanged from pre-0.4.1 output). When set, items are sorted by
// `date` descending and bucketed into labelled groups. Rows that lack a
// parseable date fall into a final "Undated" bucket so nothing is dropped.
const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];
/** Parse a YYYY-MM-DD prefix. Returns null when the date is missing or
 *  malformed — the renderer surfaces those rows in a trailing "Undated"
 *  bucket rather than dropping them. */
function parseDate(raw) {
    if (typeof raw !== 'string')
        return null;
    const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(raw.trim());
    if (!m)
        return null;
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    if (!Number.isFinite(year) || !Number.isFinite(month))
        return null;
    if (month < 1 || month > 12)
        return null;
    return { year, month };
}
function groupLabelFor(mode, parsed) {
    if (!parsed)
        return 'Undated';
    switch (mode) {
        case 'year': return String(parsed.year);
        case 'quarter': return `${parsed.year} · Q${Math.floor((parsed.month - 1) / 3) + 1}`;
        case 'month': return `${MONTHS[parsed.month - 1]} ${parsed.year}`;
        default: return '';
    }
}
/** Sort key so newer groups appear first and the "Undated" bucket sinks to
 *  the bottom. We bucket by the coarsest period the mode cares about so
 *  intra-group ordering is left to the row sort itself. */
function groupSortKey(mode, parsed) {
    if (!parsed)
        return -Infinity;
    switch (mode) {
        case 'year': return parsed.year * 100;
        case 'quarter': return parsed.year * 100 + Math.floor((parsed.month - 1) / 3);
        case 'month': return parsed.year * 100 + (parsed.month - 1);
        default: return 0;
    }
}
function News({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const groupBy = block.group_by ?? 'none';
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-news ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-news-inner" },
            React.createElement("h2", null, (0, i18n_1.pickLocale)(block.title, lang, fallback)),
            groupBy === 'none' ? (React.createElement("ul", { className: "ff-news-list" }, block.rows.map((r, i) => renderRow(r, i, lang, fallback)))) : (renderGrouped(block.rows, groupBy, lang, fallback)))));
}
function renderRow(r, i, lang, fallback) {
    return (React.createElement("li", { key: i, className: "ff-news-row" },
        React.createElement("span", { className: "ff-news-date" }, r.date),
        React.createElement("a", { className: "ff-news-link", href: r.external_link, target: "_blank", rel: "noopener noreferrer" }, (0, i18n_1.pickLocale)(r.summary, lang, fallback))));
}
function renderGrouped(rows, mode, lang, fallback) {
    // Sort items by date descending first so each bucket already has the
    // newest item on top. Undated rows end up at the tail thanks to the
    // empty-string-less-than-date comparison.
    const sorted = [...rows].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const buckets = new Map();
    for (const r of sorted) {
        const parsed = parseDate(r.date);
        const label = groupLabelFor(mode, parsed);
        const key = groupSortKey(mode, parsed);
        const existing = buckets.get(label);
        if (existing)
            existing.rows.push(r);
        else
            buckets.set(label, { label, key, rows: [r] });
    }
    const ordered = [...buckets.values()].sort((a, b) => b.key - a.key);
    return (React.createElement("div", { className: "ff-news-groups" }, ordered.map((g, gi) => (React.createElement("div", { key: gi, className: "ff-news-group" },
        React.createElement("h3", { className: "ff-news-group-label" }, g.label),
        React.createElement("ul", { className: "ff-news-list" }, g.rows.map((r, i) => renderRow(r, i, lang, fallback))))))));
}
//# sourceMappingURL=News.js.map