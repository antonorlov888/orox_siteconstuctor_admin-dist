import * as React from 'react';
import type { QABlock } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props { block: QABlock }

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
export function QA({ block }: Props): React.ReactElement {
  const { lang, fallback } = useI18n();
  const heading = pickLocale(block.heading, lang, fallback);
  const intro = pickLocale(block.intro, lang, fallback);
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

  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-qa ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      <div className="ff-qa-inner" id={`qa-${block.id}`}>
        {heading ? <h2>{heading}</h2> : null}
        {intro ? <p className="ff-qa-intro">{intro}</p> : null}

        <form className="ff-qa-form" data-visibility={visibility}>
          <label>
            <span>Your email</span>
            <input type="email" name="email" required autoComplete="email" />
          </label>
          <label>
            <span>Question</span>
            <textarea name="body" required rows={4} />
          </label>
          <div className="ff-qa-row">
            <button type="submit" className="ff-qa-submit">Submit question</button>
            <span className="ff-qa-status" role="status" aria-live="polite" />
          </div>
        </form>

        {showThreads ? (
          <ol className="ff-qa-threads">
            <li className="ff-qa-loading">Loading questions…</li>
          </ol>
        ) : null}

        <script
          dangerouslySetInnerHTML={{ __html: hydrate }}
        />
      </div>
    </section>
  );
}
