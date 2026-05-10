/**
 * v0.1.0 (Plan C) — release version + customer-id bake.
 *
 * The release pipeline (`.github/workflows/release-per-customer.yml`) sets
 * two env vars at build time:
 *
 *   RELEASE_TAG         = the semver tag (e.g. "v0.1.0")
 *   RELEASE_CUSTOMER_ID = the customer slug from .github/customers.yml
 *                         (e.g. "acme-spv-fund-i", "wf-private-credit").
 *
 * Both end up baked into the standalone Next.js bundle as compile-time
 * constants, surface in audit rows / install logs / artefact filenames, and
 * are the primary "who is this build" handle for legal-evidence chains. If a
 * leaked tarball appears in the wild, grep `RELEASE_CUSTOMER_ID` and you have
 * the source customer in <30 seconds.
 *
 * Local dev / unit tests (no env vars set) get the well-known sentinel
 * `public-trial` so we don't have to special-case the absence at every
 * call site. CI fails the build if the env vars are unset on a release-
 * lane workflow (see release-per-customer.yml).
 */

const TRIAL_SENTINEL = 'public-trial';

const rawTag = process.env.RELEASE_TAG?.trim() ?? '';
const rawCust = process.env.RELEASE_CUSTOMER_ID?.trim() ?? '';

/** Validate to a strict charset so the value can be interpolated into shell,
 *  HTML comments, JSON, log lines, and audit meta without escaping concerns. */
function validateSlug(s: string, label: string): string {
  if (s === '') return TRIAL_SENTINEL;
  if (!/^[a-z0-9._-]{1,64}$/.test(s)) {
    throw new Error(
      `${label}: must match /^[a-z0-9._-]{1,64}$/, got ${JSON.stringify(s)}`,
    );
  }
  return s;
}

export const RELEASE_TAG: string =
  rawTag === ''
    ? 'v0.0.0-dev'
    : /^v?\d+\.\d+\.\d+(-[a-z0-9.-]+)?$/.test(rawTag)
      ? rawTag
      : (() => {
          throw new Error(
            `RELEASE_TAG must be a semver string like v0.1.0; got ${JSON.stringify(rawTag)}`,
          );
        })();

export const RELEASE_CUSTOMER_ID: string = validateSlug(rawCust, 'RELEASE_CUSTOMER_ID');

/** Short hash-like identifier safe for filenames. First 12 chars of the slug
 *  (slugs are already kebab-case so they read cleanly). */
export const RELEASE_CUSTOMER_ID_SHORT: string = RELEASE_CUSTOMER_ID.slice(0, 12);

/** Detect whether this is the public WECO trial build (RELEASE_CUSTOMER_ID
 *  unset at build time). Operator UI may want to tone down the legal
 *  language for trial users. */
export const IS_TRIAL_BUILD: boolean = RELEASE_CUSTOMER_ID === TRIAL_SENTINEL;

/** Single human-readable string for log lines and HTML comments. */
export function buildTag(): string {
  return `${RELEASE_TAG} for ${RELEASE_CUSTOMER_ID}`;
}
