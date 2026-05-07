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
exports.Hero = Hero;
const React = __importStar(require("react"));
const CtaSlot_1 = require("./CtaSlot");
const i18n_1 = require("../i18n");
function Hero({ block, assetUrl }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const bg = assetUrl(block.bg_image_ref);
    const style = {};
    if (block.bg_color)
        style.backgroundColor = block.bg_color;
    if (bg)
        style.backgroundImage = `url("${bg}")`;
    const title = (0, i18n_1.pickLocale)(block.title, lang, fallback);
    const subtitle = (0, i18n_1.pickLocale)(block.legal_subtitle, lang, fallback);
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-hero ff-pad-${block.style.padding}`, style: style },
        React.createElement("div", { className: "ff-hero-inner" },
            React.createElement("h1", { className: "ff-hero-title" }, title),
            subtitle ? (React.createElement("p", { className: "ff-hero-subtitle" }, subtitle)) : null,
            block.cta_slot ? React.createElement(CtaSlot_1.CtaSlot, { slot: block.cta_slot }) : null)));
}
//# sourceMappingURL=Hero.js.map