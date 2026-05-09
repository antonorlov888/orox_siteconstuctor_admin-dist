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
exports.QA = QA;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * v0.0.79 — Q&A inbox public block.
 *
 * Static markup is just the heading + intro + form scaffold. The actual
 * threads + form behaviour are hydrated client-side by the inline JS at
 * the bottom of the section. We can't render the threads server-side
 * because the renderer pipeline produces a static HTML file at deploy
 * time; threads change every time someone submits or the GP replies.
 *
 * The hydration script:
 *   1. fetches `/sites/<slug>/qa` to get the public scrubbed thread list
 *   2. renders it into the `<ol class="ff-qa-threads">` placeholder
 *   3. wires the form's submit handler to POST `/sites/<slug>/qa`
 *
 * The slug is recovered from the page URL (the renderer sets a meta
 * tag `<meta name="ff-slug" content="...">` next to ff-lang in cli.ts —
 * we'll add that in the same release).
 */
function QA({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    const intro = (0, i18n_1.pickLocale)(block.intro, lang, fallback);
    const visibility = block.visibility ?? 'public';
    // iter-3 B8: 'request_form' (default) hides the public threads list.
    // Pre-iter-3 deployments without `mode` get the safer default.
    const mode = block.mode ?? 'request_form';
    const showThreads = mode === 'public_thread';
    // Inline JS: kept short, no external deps. The host-api endpoint URLs
    // are slug-aware via the meta tag. iter-3 B8: hydrate-time mode flag
    // makes the script skip the threads-load call in request_form mode.
    const hydrate = `
(function () {
  var meta = document.querySelector('meta[name="ff-slug"]');
  var slug = meta ? meta.getAttribute('content') : null;
  if (!slug) return;
  var root = document.getElementById(${JSON.stringify(`qa-${block.id}`)});
  if (!root) return;
  var listEl = root.querySelector('.ff-qa-threads');
  var formEl = root.querySelector('.ff-qa-form');
  var statusEl = root.querySelector('.ff-qa-status');
  var showThreads = ${JSON.stringify(showThreads)};
  function fmt(d){ try { return new Date(d).toLocaleString(); } catch(_) { return d || ''; } }
  function esc(s){ return String(s||'').replace(/[&<>]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;'}[c]; }); }
  function load() {
    fetch('/sites/' + encodeURIComponent(slug) + '/qa', { credentials: 'same-origin', headers: { 'accept': 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : { threads: [] }; })
      .then(function (body) {
        var threads = (body && body.threads) || [];
        if (!threads.length) { listEl.innerHTML = '<li class="ff-qa-empty">No questions yet.</li>'; return; }
        listEl.innerHTML = threads.map(function (t) {
          var ans = (t.answers || []).map(function (a) {
            return '<div class="ff-qa-answer"><div class="ff-qa-meta">' + esc(a.author_label) + ' · ' + esc(fmt(a.ts)) + '</div><div>' + esc(a.body) + '</div></div>';
          }).join('');
          return '<li class="ff-qa-thread">' +
            '<div class="ff-qa-meta">' + esc(t.asker_label) + ' · ' + esc(fmt(t.ts)) + '</div>' +
            '<div class="ff-qa-body">' + esc(t.body) + '</div>' +
            ans +
          '</li>';
        }).join('');
      })
      .catch(function () { /* silent */ });
  }
  if (formEl) {
    formEl.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = new FormData(formEl);
      var email = (data.get('email') || '').toString().trim();
      var qbody = (data.get('body') || '').toString().trim();
      if (!email || !qbody) { statusEl.textContent = 'Please fill in both fields.'; return; }
      statusEl.textContent = 'Submitting…';
      fetch('/sites/' + encodeURIComponent(slug) + '/qa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept': 'application/json' },
        body: JSON.stringify({ asker_email: email, body: qbody }),
        credentials: 'same-origin',
      }).then(function (r) {
        if (r.status === 201) {
          formEl.reset();
          statusEl.textContent = 'Thanks — your question is in the operator queue.';
          if (showThreads) load();
        } else if (r.status === 429) {
          statusEl.textContent = 'Too many submissions. Please try again in a minute.';
        } else {
          statusEl.textContent = 'Could not submit (' + r.status + ').';
        }
      }).catch(function () {
        statusEl.textContent = 'Network error — please try again.';
      });
    });
  }
  if (showThreads) load();
})();
`.trim();
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-qa ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-qa-inner", id: `qa-${block.id}` },
            heading ? React.createElement("h2", null, heading) : null,
            intro ? React.createElement("p", { className: "ff-qa-intro" }, intro) : null,
            React.createElement("form", { className: "ff-qa-form", "data-visibility": visibility },
                React.createElement("label", null,
                    React.createElement("span", null, "Your email"),
                    React.createElement("input", { type: "email", name: "email", required: true, autoComplete: "email" })),
                React.createElement("label", null,
                    React.createElement("span", null, "Question"),
                    React.createElement("textarea", { name: "body", required: true, rows: 4 })),
                React.createElement("div", { className: "ff-qa-row" },
                    React.createElement("button", { type: "submit", className: "ff-qa-submit" }, "Submit question"),
                    React.createElement("span", { className: "ff-qa-status", role: "status", "aria-live": "polite" }))),
            showThreads ? (React.createElement("ol", { className: "ff-qa-threads" },
                React.createElement("li", { className: "ff-qa-loading" }, "Loading questions\u2026"))) : null,
            React.createElement("script", { dangerouslySetInnerHTML: { __html: hydrate } }))));
}
//# sourceMappingURL=QA.js.map