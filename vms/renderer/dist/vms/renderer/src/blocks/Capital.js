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
exports.Capital = Capital;
const React = __importStar(require("react"));
const i18n_1 = require("../i18n");
/**
 * v0.0.82 — Capital tracker block (LP-private).
 *
 * Renders only a heading + container. The hydration script fetches
 * `GET /sites/<slug>/capital/me`; the host returns ONLY the row whose
 * investor_email matches the session cookie. The static HTML never
 * carries any capital figures — the page source is safe to view.
 *
 * Three render states:
 *   * unauthenticated — the script gets 401, shows a "Login required"
 *     message with a quick anchor to the gated portal stub.
 *   * authenticated, no row — host returns 404; we show "No
 *     allocation found for this email" so the LP knows whom to
 *     contact.
 *   * authenticated + matched — populate the four KPIs + optional
 *     NAV sparkline.
 */
function Capital({ block }) {
    const { lang, fallback } = (0, i18n_1.useI18n)();
    const heading = (0, i18n_1.pickLocale)(block.heading, lang, fallback);
    const showSparkline = block.show_nav_history === true;
    const hydrate = `
(function () {
  var meta = document.querySelector('meta[name="ff-slug"]');
  var slug = meta ? meta.getAttribute('content') : null;
  if (!slug) return;
  var root = document.getElementById(${JSON.stringify(`capital-${block.id}`)});
  if (!root) return;
  var statusEl = root.querySelector('.ff-capital-status');
  var bodyEl = root.querySelector('.ff-capital-body');
  function fmt(n, ccy){
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: ccy || 'USD', maximumFractionDigits: 0 }).format(n); }
    catch (_) { return (ccy || '') + ' ' + Math.round(n).toLocaleString(); }
  }
  function fmtDate(s){ if (!s) return ''; try { return new Date(s).toISOString().slice(0,10); } catch(_) { return s; } }
  function sparkline(history) {
    if (!history || history.length < 2) return '';
    var w = 200, h = 40;
    var navs = history.map(function (p) { return p.nav; });
    var lo = Math.min.apply(null, navs);
    var hi = Math.max.apply(null, navs);
    var range = hi - lo || 1;
    var step = w / (history.length - 1);
    var pts = history.map(function (p, i) {
      var x = (i * step).toFixed(1);
      var y = (h - ((p.nav - lo) / range) * h).toFixed(1);
      return x + ',' + y;
    }).join(' ');
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-label="NAV history">' +
      '<polyline fill="none" stroke="currentColor" stroke-width="2" points="' + pts + '"/></svg>';
  }
  fetch('/sites/' + encodeURIComponent(slug) + '/capital/me', { credentials: 'same-origin', headers: { 'accept': 'application/json' } })
    .then(function (r) {
      if (r.status === 401) { statusEl.textContent = 'Log in to view your capital position.'; return null; }
      if (r.status === 404) { statusEl.textContent = 'No capital row is configured for your email yet. Contact the GP if this is unexpected.'; return null; }
      if (!r.ok) { statusEl.textContent = 'Could not load capital position (' + r.status + ').'; return null; }
      return r.json();
    })
    .then(function (body) {
      if (!body || !body.row) return;
      statusEl.textContent = '';
      var row = body.row;
      var ccy = body.currency || 'USD';
      var spark = body.show_nav_history ? sparkline(row.nav_history || []) : '';
      bodyEl.innerHTML =
        '<dl class="ff-capital-grid">' +
          '<div><dt>Committed</dt><dd>' + fmt(row.committed, ccy) + '</dd></div>' +
          '<div><dt>Called</dt><dd>'    + fmt(row.called,    ccy) + '</dd></div>' +
          '<div><dt>Distributed</dt><dd>' + fmt(row.distributed, ccy) + '</dd></div>' +
          '<div><dt>NAV</dt><dd>'       + fmt(row.nav,       ccy) + '</dd></div>' +
        '</dl>' +
        (row.last_updated ? '<p class="ff-capital-stamp">Last updated ' + fmtDate(row.last_updated) + '</p>' : '') +
        (spark ? '<div class="ff-capital-spark">' + spark + '</div>' : '');
    })
    .catch(function () { statusEl.textContent = 'Network error.'; });
})();
`.trim();
    return (React.createElement("section", { id: block.anchor_id, className: `ff-block ff-capital ff-pad-${block.style.padding}`, style: block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined },
        React.createElement("div", { className: "ff-capital-inner", id: `capital-${block.id}` },
            heading ? React.createElement("h2", null, heading) : null,
            React.createElement("p", { className: "ff-capital-status", role: "status", "aria-live": "polite" }, "Loading capital position\u2026"),
            React.createElement("div", { className: "ff-capital-body" }),
            showSparkline ? React.createElement("noscript", null,
                React.createElement("p", null, "NAV history requires JavaScript.")) : null,
            React.createElement("script", { dangerouslySetInnerHTML: { __html: hydrate } }))));
}
//# sourceMappingURL=Capital.js.map