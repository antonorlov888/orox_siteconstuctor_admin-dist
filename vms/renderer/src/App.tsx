import * as React from 'react';
import type { AnyBlock, SiteConfig } from '../../../shared/blocks';
import { Navigation } from './blocks/Navigation';
import { Hero } from './blocks/Hero';
import { TextImage } from './blocks/TextImage';
import { Documents } from './blocks/Documents';
import { Footer } from './blocks/Footer';
import { Activity } from './blocks/Activity';
import { News } from './blocks/News';
import { Contacts } from './blocks/Contacts';
import { Accordion } from './blocks/Accordion';
import { Table } from './blocks/Table';
import { Divider } from './blocks/Divider';
import { Stats } from './blocks/Stats';
import { Team } from './blocks/Team';
import { Gallery } from './blocks/Gallery';
import { Logos } from './blocks/Logos';
import { Cta } from './blocks/Cta';
import { Schedule } from './blocks/Schedule';
import { Embed } from './blocks/Embed';
import { QA } from './blocks/QA';
import { Capital } from './blocks/Capital';
import { Login } from './blocks/Login';
import { I18nContext, resolveLanguages, pickLocale, type I18nContextValue } from './i18n';

// Re-export for blocks / callers that previously imported the hook from here.
// The canonical source is `./i18n` — keep this export for back-compat.
export { useI18n, I18nContext } from './i18n';
export type { I18nContextValue } from './i18n';

interface AppProps {
  config: SiteConfig;
  assetUrl: (ref?: string) => string | undefined;
  /** Stage 3d — BCP-47 code to render this pass with. Defaults to
   *  `site.default_language` (or the first entry in `site.languages`, or
   *  'en') when omitted. Callers wanting one HTML file per language invoke
   *  the renderer once per language code. */
  lang?: string;
}

function renderBlock(
  block: AnyBlock,
  slug: string,
  assetUrl: AppProps['assetUrl'],
  config: SiteConfig,
): React.ReactElement | null {
  switch (block.type) {
    case 'navigation': return <Navigation key={block.id} block={block} assetUrl={assetUrl} slug={slug} />;
    case 'hero':       return <Hero       key={block.id} block={block} assetUrl={assetUrl} />;
    case 'text_image': return <TextImage  key={block.id} block={block} assetUrl={assetUrl} />;
    case 'documents':  return <Documents  key={block.id} block={block} slug={slug} />;
    case 'footer':     return <Footer     key={block.id} block={block} />;
    case 'activity':   return <Activity   key={block.id} block={block} assetUrl={assetUrl} />;
    case 'news':       return <News       key={block.id} block={block} />;
    case 'contacts':   return <Contacts   key={block.id} block={block} />;
    case 'accordion':  return <Accordion  key={block.id} block={block} />;
    case 'table':      return <Table      key={block.id} block={block} />;
    case 'divider':    return <Divider    key={block.id} block={block} />;
    // Stage 3c — additive block types. Unknown `type` values (e.g. a future
    // schema revision rolled out before a host updates) fall through to null
    // per §12.3: "unknown types are skipped in the renderer for now."
    case 'stats':      return <Stats      key={block.id} block={block} />;
    case 'team':       return <Team       key={block.id} block={block} assetUrl={assetUrl} />;
    case 'gallery':    return <Gallery    key={block.id} block={block} assetUrl={assetUrl} />;
    case 'logos':      return <Logos      key={block.id} block={block} assetUrl={assetUrl} />;
    case 'cta':        return <Cta        key={block.id} block={block} />;
    case 'schedule':   return <Schedule   key={block.id} block={block} />;
    case 'embed':      return <Embed      key={block.id} block={block} />;
    case 'qa':         return <QA         key={block.id} block={block} />;
    case 'capital':    return <Capital    key={block.id} block={block} />;
    case 'login':      return <Login      key={block.id} block={block} config={config} />;
    default:
      // Unknown block type — skip. See stage-3c back-compat note above.
      return null;
  }
}

export function App({ config, assetUrl, lang }: AppProps): React.ReactElement {
  const { languages, defaultLanguage } = resolveLanguages(config);
  const activeLang = lang && languages.includes(lang) ? lang : defaultLanguage;
  const blocks = [...config.blocks]
    .filter((b) => b.visible !== false)
    .sort((a, b) => a.order - b.order);
  const ctx: I18nContextValue = {
    lang: activeLang,
    fallback: defaultLanguage,
    languages,
  };
  // v0.0.80 — investor portal hydration script. Inserted ONCE on the page
  // when the site has the portal enabled. It checks the cookie via
  // /sites/<slug>/investor/me; on success unhides every `[data-ff-gated]`
  // block, otherwise leaves them collapsed with the inline NDA + email form.
  const portalEnabled = config.investor_portal?.enabled === true;
  const accreditationText = pickLocale(config.investor_portal?.accreditation_text, activeLang, defaultLanguage);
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

  return (
    <I18nContext.Provider value={ctx}>
      <a id="top" />
      {blocks.map((b) => {
        const node = renderBlock(b, config.slug, assetUrl, config);
        if (!node) return null;
        if (b.visibility === 'gated' && portalEnabled) {
          return (
            <React.Fragment key={b.id}>
              {/* Real content — hidden until JS confirms a session. */}
              <div data-ff-gated="block" data-block-id={b.id} hidden>
                {node}
              </div>
              {/* Public placeholder — login / NDA form. */}
              <section
                data-ff-gated="login"
                data-block-id={b.id}
                className={`ff-block ff-gated-stub ff-pad-${b.style.padding}`}
              >
                <div className="ff-gated-inner">
                  <h2>Investor portal</h2>
                  <p>
                    This section is reserved for our investor list. Enter
                    your email and accept the NDA to receive a one-time
                    access link.
                  </p>
                  <form data-ff-login data-require-accreditation={requireAccreditation ? '1' : '0'}>
                    <label>
                      <span>Email</span>
                      <input type="email" name="email" required autoComplete="email" />
                    </label>
                    <label style={{ display: 'block', marginTop: 8 }}>
                      <input type="checkbox" name="nda" required />
                      {' '}I have read and accept the non-disclosure agreement.
                    </label>
                    {accreditationText ? (
                      <label style={{ display: 'block', marginTop: 8 }}>
                        <input type="checkbox" name="accreditation" required={requireAccreditation} />
                        {' '}{accreditationText}
                      </label>
                    ) : null}
                    <div style={{ marginTop: 8 }}>
                      <button type="submit">Request access link</button>
                      <span className="ff-login-status" role="status" aria-live="polite" />
                    </div>
                  </form>
                </div>
              </section>
            </React.Fragment>
          );
        }
        return node;
      })}
      {portalEnabled && (
        <script dangerouslySetInnerHTML={{ __html: hydrate }} />
      )}
    </I18nContext.Provider>
  );
}
