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
exports.Login = Login;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * v0.0.127 — Standalone Login block.
 *
 * Renders one of three states (the choice is made at hydration time by the
 * inline script in App.tsx, which already runs once per page when the
 * portal is enabled):
 *
 *   1. portal disabled       → render nothing (operator sees the block in
 *                              the editor but visitors don't see it on the
 *                              public site)
 *   2. portal on, anon       → email + NDA + accreditation form (default)
 *   3. portal on, signed-in  → "Signed in as <email>" pill + Sign out btn
 *
 * The same `[data-ff-gated]` data attributes the existing inline placeholder
 * uses are reused here, so the existing hydration script flips visibility
 * for both surfaces with no extra wiring.
 */
function Login({ block, config }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const portalEnabled = config.investor_portal?.enabled === true;
    if (!portalEnabled)
        return null;
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback) || 'Investor sign in';
    const intro = (0, i18n_1.pickLocale)(block.intro, lang, fallback);
    const buttonLabel = (0, i18n_1.pickLocale)(block.button_label, lang, fallback) || 'Send sign-in link';
    const accreditationText = (0, i18n_1.pickLocale)(config.investor_portal?.accreditation_text, lang, fallback);
    const ndaText = (0, i18n_1.pickLocale)(config.investor_portal?.nda_text, lang, fallback);
    const requireAccreditation = config.investor_portal?.require_accreditation === true;
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-login ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-login-anon", "data-ff-gated": "login" },
            React.createElement("h2", null, heading),
            intro && React.createElement("p", null, intro),
            React.createElement("form", { "data-ff-login": true, "data-require-accreditation": requireAccreditation ? '1' : '0' },
                React.createElement("label", null,
                    React.createElement("span", null, "Email"),
                    React.createElement("input", { type: "email", name: "email", required: true, autoComplete: "email" })),
                React.createElement("label", { style: { display: 'block', marginTop: 8 } },
                    React.createElement("input", { type: "checkbox", name: "nda", required: true }),
                    ' ',
                    ndaText || 'I have read and accept the non-disclosure agreement.'),
                accreditationText ? (React.createElement("label", { style: { display: 'block', marginTop: 8 } },
                    React.createElement("input", { type: "checkbox", name: "accreditation", required: requireAccreditation }),
                    ' ',
                    accreditationText)) : null,
                React.createElement("div", { style: { marginTop: 8 } },
                    React.createElement("button", { type: "submit" }, buttonLabel),
                    React.createElement("span", { className: "ff-login-status", role: "status", "aria-live": "polite" })))),
        React.createElement("div", { className: "ff-login-signed-in", "data-ff-gated": "block", "data-block-id": block.id, hidden: true },
            React.createElement("p", null,
                "Signed in as ",
                React.createElement("strong", { "data-ff-investor-email": true })),
            React.createElement("form", { "data-ff-logout": true, method: "post", action: `/sites/${config.slug}/investor/logout`, style: { display: 'inline' } },
                React.createElement("button", { type: "submit" }, "Sign out")))));
}
//# sourceMappingURL=Login.js.map