import * as React from 'react';
import type { LoginBlock, SiteConfig } from '../../../../shared/blocks';
import { useI18n, pickLocale } from '../i18n';

interface Props {
  block: LoginBlock;
  config: SiteConfig;
}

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
export function Login({ block, config }: Props): React.ReactElement | null {
  const { lang, fallback } = useI18n();
  const portalEnabled = config.investor_portal?.enabled === true;
  if (!portalEnabled) return null;

  const heading =
    pickLocale(block.heading, lang, fallback) || 'Investor sign in';
  const intro = pickLocale(block.intro, lang, fallback);
  const buttonLabel =
    pickLocale(block.button_label, lang, fallback) || 'Send sign-in link';
  const accreditationText = pickLocale(
    config.investor_portal?.accreditation_text,
    lang,
    fallback,
  );
  const ndaText = pickLocale(config.investor_portal?.nda_text, lang, fallback);
  const requireAccreditation =
    config.investor_portal?.require_accreditation === true;

  return (
    <section
      id={block.anchor_id}
      className={`ff-block ff-login ff-pad-${block.style.padding}`}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
    >
      {/* Anonymous state — visible by default, hidden by hydration when
          a session cookie is found. */}
      <div className="ff-login-anon" data-ff-gated="login">
        <h2>{heading}</h2>
        {intro && <p>{intro}</p>}
        <form data-ff-login data-require-accreditation={requireAccreditation ? '1' : '0'}>
          <label>
            <span>Email</span>
            <input type="email" name="email" required autoComplete="email" />
          </label>
          <label style={{ display: 'block', marginTop: 8 }}>
            <input type="checkbox" name="nda" required />
            {' '}{ndaText || 'I have read and accept the non-disclosure agreement.'}
          </label>
          {accreditationText ? (
            <label style={{ display: 'block', marginTop: 8 }}>
              <input type="checkbox" name="accreditation" required={requireAccreditation} />
              {' '}{accreditationText}
            </label>
          ) : null}
          <div style={{ marginTop: 8 }}>
            <button type="submit">{buttonLabel}</button>
            <span className="ff-login-status" role="status" aria-live="polite" />
          </div>
        </form>
      </div>

      {/* Signed-in state — hidden by default, unhidden by hydration when
          a session cookie is found. App.tsx's hydration script populates
          [data-ff-investor-email] from the /investor/me payload. */}
      <div className="ff-login-signed-in" data-ff-gated="block" data-block-id={block.id} hidden>
        <p>
          Signed in as <strong data-ff-investor-email />
        </p>
        <form
          data-ff-logout
          method="post"
          action={`/sites/${config.slug}/investor/logout`}
          style={{ display: 'inline' }}
        >
          <button type="submit">Sign out</button>
        </form>
      </div>
    </section>
  );
}
