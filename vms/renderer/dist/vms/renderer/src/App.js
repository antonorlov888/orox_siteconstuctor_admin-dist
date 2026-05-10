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
exports.I18nContext = exports.useI18n = void 0;
exports.App = App;
const React = __importStar(require("react"));
const Navigation_1 = require("./blocks/Navigation");
const Hero_1 = require("./blocks/Hero");
const TextImage_1 = require("./blocks/TextImage");
const Documents_1 = require("./blocks/Documents");
const Footer_1 = require("./blocks/Footer");
const Activity_1 = require("./blocks/Activity");
const News_1 = require("./blocks/News");
const Contacts_1 = require("./blocks/Contacts");
const Accordion_1 = require("./blocks/Accordion");
const Table_1 = require("./blocks/Table");
const Divider_1 = require("./blocks/Divider");
const Stats_1 = require("./blocks/Stats");
const Team_1 = require("./blocks/Team");
const Gallery_1 = require("./blocks/Gallery");
const Logos_1 = require("./blocks/Logos");
const Cta_1 = require("./blocks/Cta");
const Schedule_1 = require("./blocks/Schedule");
const Embed_1 = require("./blocks/Embed");
const QA_1 = require("./blocks/QA");
const Capital_1 = require("./blocks/Capital");
const Login_1 = require("./blocks/Login");
const i18n_1 = require("./i18n");
// Re-export for blocks / callers that previously imported the hook from here.
// The canonical source is `./i18n` — keep this export for back-compat.
var i18n_2 = require("./i18n");
Object.defineProperty(exports, "useI18n", { enumerable: true, get: function () { return i18n_2.useI18n; } });
Object.defineProperty(exports, "I18nContext", { enumerable: true, get: function () { return i18n_2.I18nContext; } });
function renderBlock(block, slug, assetUrl, config) {
    switch (block.type) {
        case 'navigation': return React.createElement(Navigation_1.Navigation, { key: block.id, block: block, assetUrl: assetUrl, slug: slug });
        case 'hero': return React.createElement(Hero_1.Hero, { key: block.id, block: block, assetUrl: assetUrl });
        case 'text_image': return React.createElement(TextImage_1.TextImage, { key: block.id, block: block, assetUrl: assetUrl });
        case 'documents': return React.createElement(Documents_1.Documents, { key: block.id, block: block, slug: slug });
        case 'footer': return React.createElement(Footer_1.Footer, { key: block.id, block: block });
        case 'activity': return React.createElement(Activity_1.Activity, { key: block.id, block: block, assetUrl: assetUrl });
        case 'news': return React.createElement(News_1.News, { key: block.id, block: block });
        case 'contacts': return React.createElement(Contacts_1.Contacts, { key: block.id, block: block });
        case 'accordion': return React.createElement(Accordion_1.Accordion, { key: block.id, block: block });
        case 'table': return React.createElement(Table_1.Table, { key: block.id, block: block });
        case 'divider': return React.createElement(Divider_1.Divider, { key: block.id, block: block });
        // Stage 3c — additive block types. Unknown `type` values (e.g. a future
        // schema revision rolled out before a host updates) fall through to null
        // per §12.3: "unknown types are skipped in the renderer for now."
        case 'stats': return React.createElement(Stats_1.Stats, { key: block.id, block: block });
        case 'team': return React.createElement(Team_1.Team, { key: block.id, block: block, assetUrl: assetUrl });
        case 'gallery': return React.createElement(Gallery_1.Gallery, { key: block.id, block: block, assetUrl: assetUrl });
        case 'logos': return React.createElement(Logos_1.Logos, { key: block.id, block: block, assetUrl: assetUrl });
        case 'cta': return React.createElement(Cta_1.Cta, { key: block.id, block: block });
        case 'schedule': return React.createElement(Schedule_1.Schedule, { key: block.id, block: block });
        case 'embed': return React.createElement(Embed_1.Embed, { key: block.id, block: block });
        case 'qa': return React.createElement(QA_1.QA, { key: block.id, block: block });
        case 'capital': return React.createElement(Capital_1.Capital, { key: block.id, block: block });
        case 'login': return React.createElement(Login_1.Login, { key: block.id, block: block, config: config });
        default:
            // Unknown block type — skip. See stage-3c back-compat note above.
            return null;
    }
}
function App({ config, assetUrl, lang }) {
    const { languages, defaultLanguage } = (0, i18n_1.resolveLanguages)(config);
    const activeLang = lang && languages.includes(lang) ? lang : defaultLanguage;
    const blocks = [...config.blocks]
        .filter((b) => b.visible !== false)
        .sort((a, b) => a.order - b.order);
    const ctx = {
        lang: activeLang,
        fallback: defaultLanguage,
        languages,
    };
    // v0.0.80 — investor portal hydration script. Inserted ONCE on the page
    // when the site has the portal enabled. It checks the cookie via
    // /sites/<slug>/investor/me; on success unhides every `[data-ff-gated]`
    // block, otherwise leaves them collapsed with the inline NDA + email form.
    const portalEnabled = config.investor_portal?.enabled === true;
    const accreditationText = (0, i18n_1.pickLocale)(config.investor_portal?.accreditation_text, activeLang, defaultLanguage);
    const requireAccreditation = config.investor_portal?.require_accreditation === true;
    const hydrate = portalEnabled ? `
(function () {
  var meta = document.querySelector('meta[name="ff-slug"]');
  var slug = meta ? meta.getAttribute('content') : null;
  if (!slug) return;
  var SLUG = encodeURIComponent(slug);
  fetch('/sites/' + SLUG + '/investor/me', { credentials: 'same-origin', headers: { 'accept': 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : { authenticated: false }; })
    .then(function (body) {
      if (body && body.authenticated) {
        document.querySelectorAll('[data-ff-gated="block"]').forEach(function (el) {
          el.removeAttribute('hidden');
        });
        document.querySelectorAll('[data-ff-gated="login"]').forEach(function (el) {
          el.setAttribute('hidden', '');
        });
        document.querySelectorAll('[data-ff-investor-email]').forEach(function (el) {
          el.textContent = body.email || '';
        });
      }
    })
    .catch(function () { /* silent */ });
  // v0.0.127 — Hook logout forms. Native form POST would render the host-api
  // JSON response; we want to clear the cookie + reload the current page.
  document.querySelectorAll('form[data-ff-logout]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      fetch('/sites/' + SLUG + '/investor/logout', {
        method: 'POST',
        credentials: 'same-origin',
      }).finally(function () { window.location.reload(); });
    });
  });

  // Hook the per-block login forms.
  document.querySelectorAll('form[data-ff-login]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = new FormData(form);
      var email = (data.get('email') || '').toString().trim();
      var nda = data.get('nda') === 'on';
      var accreditation = data.get('accreditation') === 'on';
      var requireAcc = form.getAttribute('data-require-accreditation') === '1';
      var status = form.querySelector('.ff-login-status');
      if (!email || !nda) { if (status) status.textContent = 'Email + NDA required.'; return; }
      if (requireAcc && !accreditation) { if (status) status.textContent = 'Please confirm the accreditation statement.'; return; }
      if (status) status.textContent = 'Sending link…';
      fetch('/sites/' + SLUG + '/investor/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept': 'application/json' },
        body: JSON.stringify({ email: email, accreditation: accreditation }),
        credentials: 'same-origin',
      }).then(function (r) {
        if (r.ok) {
          if (status) status.textContent = 'If you are on the investor list, a one-time link has been minted. The GP will forward it to your email shortly.';
        } else if (r.status === 429) {
          if (status) status.textContent = 'Too many attempts. Please try again in a minute.';
        } else if (r.status === 400) {
          if (status) status.textContent = 'Please complete every required field.';
        } else {
          if (status) status.textContent = 'Could not request a link (' + r.status + ').';
        }
      }).catch(function () {
        if (status) status.textContent = 'Network error.';
      });
    });
  });
})();
`.trim() : '';
    return (React.createElement(i18n_1.I18nContext.Provider, { value: ctx },
        React.createElement("a", { id: "top" }),
        blocks.map((b) => {
            const node = renderBlock(b, config.slug, assetUrl, config);
            if (!node)
                return null;
            if (b.visibility === 'gated' && portalEnabled) {
                return (React.createElement(React.Fragment, { key: b.id },
                    React.createElement("div", { "data-ff-gated": "block", "data-block-id": b.id, hidden: true }, node),
                    React.createElement("section", { "data-ff-gated": "login", "data-block-id": b.id, className: `ff-block ff-gated-stub ff-pad-${b.style.padding}` },
                        React.createElement("div", { className: "ff-gated-inner" },
                            React.createElement("h2", null, "Investor portal"),
                            React.createElement("p", null, "This section is reserved for our investor list. Enter your email and accept the NDA to receive a one-time access link."),
                            React.createElement("form", { "data-ff-login": true, "data-require-accreditation": requireAccreditation ? '1' : '0' },
                                React.createElement("label", null,
                                    React.createElement("span", null, "Email"),
                                    React.createElement("input", { type: "email", name: "email", required: true, autoComplete: "email" })),
                                React.createElement("label", { style: { display: 'block', marginTop: 8 } },
                                    React.createElement("input", { type: "checkbox", name: "nda", required: true }),
                                    ' ',
                                    "I have read and accept the non-disclosure agreement."),
                                accreditationText ? (React.createElement("label", { style: { display: 'block', marginTop: 8 } },
                                    React.createElement("input", { type: "checkbox", name: "accreditation", required: requireAccreditation }),
                                    ' ',
                                    accreditationText)) : null,
                                React.createElement("div", { style: { marginTop: 8 } },
                                    React.createElement("button", { type: "submit" }, "Request access link"),
                                    React.createElement("span", { className: "ff-login-status", role: "status", "aria-live": "polite" })))))));
            }
            return node;
        }),
        portalEnabled && (React.createElement("script", { dangerouslySetInnerHTML: { __html: hydrate } }))));
}
//# sourceMappingURL=App.js.map