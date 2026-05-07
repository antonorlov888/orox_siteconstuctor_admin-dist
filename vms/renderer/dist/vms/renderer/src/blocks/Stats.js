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
exports.Stats = Stats;
const React = __importStar(require("react"));
const CtaSlot_1 = require("./CtaSlot");
const i18n_1 = require("../i18n");
function formatDelta(n) {
    const abs = Math.abs(n);
    // Trim trailing zeros after a max of 2dp: "+1.20" → "+1.2" but "+1" stays "+1".
    const s = abs.toFixed(2).replace(/\.?0+$/, '');
    return s;
}
/**
 * Stage 3c — Metric Tiles. Grid of 2 / 3 / 4 columns (default 3). Values are
 * free-form strings so users aren't constrained to numeric formats; optional
 * delta pill shows green (up) or red (down) with a triangle glyph.
 *
 * Stage 3d — heading and each tile's label localise; `value` stays plain by
 * design (users decide whether "$1.2B" translates).
 */
function Stats({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const cols = block.columns ?? 3;
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-stats ff-stats-cols-${cols} ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-stats-inner" },
            heading ? React.createElement("h2", null, heading) : null,
            React.createElement("div", { className: "ff-stats-grid" }, block.items.map((item, i) => {
                const hasDelta = typeof item.delta_pct === 'number' && item.delta_direction;
                return (React.createElement("div", { key: i, className: "ff-stats-tile" },
                    React.createElement("div", { className: "ff-stats-value" }, item.value),
                    React.createElement("div", { className: "ff-stats-label" }, (0, i18n_1.pickLocale)(item.label, lang, fallback)),
                    hasDelta && (React.createElement("div", { className: `ff-stats-delta ff-stats-delta-${item.delta_direction}` },
                        item.delta_direction === 'up' ? '▲' : '▼',
                        ' ',
                        item.delta_direction === 'up' ? '+' : '-',
                        formatDelta(item.delta_pct),
                        "%"))));
            })),
            block.cta_slot ? React.createElement(CtaSlot_1.CtaSlot, { slot: block.cta_slot }) : null)));
}
//# sourceMappingURL=Stats.js.map