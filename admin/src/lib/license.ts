/**
 * Commercial license verification.
 *
 * ## Model
 *
 * Each customer receives an Ed25519-signed JWT ("license key") that encodes
 * their entitlements. Admin verifies the signature **offline** at startup
 * and on every runtime gate using an embedded public key. Private signing
 * key never leaves the licensor's offline vault; the public key here is
 * inert.
 *
 * The *software* has a built-in public key. The *deployment* has a license
 * key delivered out-of-band in the welcome pack. No network callback, ever.
 * This is the invariant that makes the design acceptable to funds with
 * egress-restricted networks.
 *
 * ## Entitlement enforcement
 *
 * License gate is a "polite" gate — a determined adversary with source
 * access can remove it in minutes. The actual DRM is the signed MSA; this
 * module exists so that honest customers stay within the bounds they
 * purchased, and so unauthorised modification of the gate is a contract
 * breach we can name explicitly in §3(e) of the MSA.
 *
 * ## Grace period
 *
 * After `exp`, the admin enters a 14-day "grace" window: the app still
 * boots, deploys still work (critical — customer's SPV sites must not go
 * dark mid-renewal negotiation), but new resources (hosts, users) are
 * blocked and a prominent banner surfaces. After 14 days the admin enters
 * read-only mode: existing sites on host VMs keep serving visitors, but
 * every admin write path refuses until the license is renewed.
 */

import { jwtVerify, importSPKI, type JWTPayload } from 'jose';

/**
 * Embedded public keys. Regenerate the production key with:
 *   openssl genpkey -algorithm ed25519 -out license-signing.key
 *   openssl pkey -in license-signing.key -pubout -out license-signing.pub
 * and paste the contents of `license-signing.pub` over the placeholder
 * below. The private key stays in an offline vault (see docs/LICENSING.md).
 *
 * The placeholder in PROD_LICENSE_PUBLIC_KEY_PEM is replaced at build time
 * by CI for production releases from the LICENSE_PUBLIC_KEY GitHub Actions
 * secret. Until that substitution runs the placeholder is unimportable
 * (underscores aren't valid base64) and is silently skipped at verify
 * time — dev builds rely on the WECO trial key or FF_LICENSE_PUBLIC_KEY_OVERRIDE.
 */
const PROD_LICENSE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAVTn81b0kO+34B0sp7y8m9Szq5T9WVlu+RIyETKX9eT8=
-----END PUBLIC KEY-----`;

/**
 * WECO trial signing key — the server-side mint at weco.nexaxt.com signs
 * trial-tier (and referral-coded) JWTs with the matching private key
 * (/home/nexaxt/.orox_trial_signing.key on the WECO API host). Trial JWTs
 * carry kid="weco-trial-757c86d4d346..." in the JOSE header. Embedding the
 * pubkey here lets every customer admin install validate trial licenses
 * without operator-side per-host overrides. Cap and expiry are enforced by
 * the entitlement claims in the JWT itself, not by the key choice.
 */
const WECO_TRIAL_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAwV0MCAqonCkYhmwM+XZGvBq4UmqKcseQM2xVestPXXo=
-----END PUBLIC KEY-----`;

function getCandidatePems(): string[] {
  const candidates: string[] = [];
  const override = process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE?.trim();
  if (override) candidates.push(override);
  candidates.push(PROD_LICENSE_PUBLIC_KEY_PEM);
  candidates.push(WECO_TRIAL_PUBLIC_KEY_PEM);
  return [...new Set(candidates)];
}

const ISSUER = 'orox-admin-licensor';
const AUDIENCE = 'orox-admin';
const ALG = 'EdDSA';
const GRACE_MS = 14 * 24 * 60 * 60 * 1000;
const LICENSE_CACHE_MS = 60 * 1000;

export interface LicenseEntitlements {
  license_id: string;
  customer_name: string;
  max_hosts: number;
  max_admin_users: number;
  features: readonly string[];
  support_tier: 'none' | 'standard' | 'premium';
  issued_at: Date;
  expires_at: Date;
}

export type LicenseStatus =
  | { kind: 'missing'; reason: string }
  | { kind: 'invalid'; reason: string }
  | { kind: 'active'; entitlements: LicenseEntitlements }
  | { kind: 'grace'; entitlements: LicenseEntitlements; grace_ends_at: Date }
  | { kind: 'expired'; entitlements: LicenseEntitlements };

interface LicenseJWTPayload extends JWTPayload {
  license_id: string;
  customer_name: string;
  max_hosts: number;
  max_admin_users: number;
  features: string[];
  support_tier: 'none' | 'standard' | 'premium';
}

// v0.0.103 — hoist license caches onto globalThis so state survives across
// the multiple compiled chunks Next.js / Turbopack produces. Each chunk
// gets its own module-level binding; without the global trampoline,
// instrumentation.ts populates one chunk's cache while route handlers
// read another chunk's empty cache and throw "license signature not
// loaded". Reads/writes go through `_ffLC.cachedX` (single shared object).
type _FfLicenseGlobalCache = {
  cachedKeys: CryptoKey[] | null;
  cachedStatus: { at: number; status: LicenseStatus } | null;
  cachedLicenseSig: Buffer | null;
};
const _FF_LICENSE_GLOBAL_KEY = Symbol.for('ff-admin/license-cache/v1');
const _ffLC: _FfLicenseGlobalCache = ((): _FfLicenseGlobalCache => {
  const g = globalThis as typeof globalThis & {
    [_FF_LICENSE_GLOBAL_KEY]?: _FfLicenseGlobalCache;
  };
  if (!g[_FF_LICENSE_GLOBAL_KEY]) {
    g[_FF_LICENSE_GLOBAL_KEY] = {
      cachedKeys: null,
      cachedStatus: null,
      cachedLicenseSig: null,
    };
  }
  return g[_FF_LICENSE_GLOBAL_KEY]!;
})();

async function getPublicKeys(): Promise<CryptoKey[]> {
  if (_ffLC.cachedKeys) return _ffLC.cachedKeys;
  const keys: CryptoKey[] = [];
  const skipped: string[] = [];
  for (const pem of getCandidatePems()) {
    try {
      const key = (await importSPKI(pem, ALG)) as CryptoKey;
      keys.push(key);
    } catch (err) {
      // Placeholder PEM (pre-release substitution) is intentionally invalid
      // base64 — silently skip. A custom override env var that fails to
      // parse is also not fatal as long as another key works.
      skipped.push((err as Error).message);
    }
  }
  if (keys.length === 0) {
    throw new Error(
      `license: no usable embedded public key — rebuild with a valid Ed25519 SPKI PEM (skipped ${skipped.length} candidate(s): ${skipped.join('; ')}).`
    );
  }
  _ffLC.cachedKeys = keys;
  return _ffLC.cachedKeys;
}

/**
 * Read the raw license JWT (env-or-file) without verifying. Exported so
 * callers that need to send the token over the wire (e.g. Plan H heartbeat)
 * can pull it without pulling in the full status compute path. Verification
 * still happens server-side; never trust an unverified token locally.
 */
export function getLicenseTokenRaw(): string | null {
  return readLicenseToken();
}

function readLicenseToken(): string | null {
  const fromEnv = process.env.FF_LICENSE_KEY?.trim();
  if (fromEnv && fromEnv.length > 0) return fromEnv;
  // Fallback: operator-provisioned file at /etc/ff-admin/license.key (0400,
  // root-owned). install.sh copies the env value into this file so that
  // systemd's EnvironmentFile= isn't the only source of truth.
  const filePath = process.env.FF_LICENSE_FILE ?? '/etc/ff-admin/license.key';
  try {
    // Lazy import — avoid pulling fs into Edge runtime paths.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs') as typeof import('node:fs');
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8').trim();
      if (raw.length > 0) return raw;
    }
  } catch {
    // Ignore — handled as `missing` below.
  }
  return null;
}

function isValidPayload(p: JWTPayload): p is LicenseJWTPayload {
  return (
    typeof (p as LicenseJWTPayload).license_id === 'string' &&
    typeof (p as LicenseJWTPayload).customer_name === 'string' &&
    typeof (p as LicenseJWTPayload).max_hosts === 'number' &&
    typeof (p as LicenseJWTPayload).max_admin_users === 'number' &&
    Array.isArray((p as LicenseJWTPayload).features) &&
    typeof (p as LicenseJWTPayload).support_tier === 'string' &&
    typeof p.exp === 'number' &&
    typeof p.iat === 'number'
  );
}

function toEntitlements(p: LicenseJWTPayload): LicenseEntitlements {
  return {
    license_id: p.license_id,
    customer_name: p.customer_name,
    max_hosts: p.max_hosts,
    max_admin_users: p.max_admin_users,
    features: Object.freeze([...p.features]),
    support_tier: p.support_tier,
    issued_at: new Date(p.iat! * 1000),
    expires_at: new Date(p.exp! * 1000),
  };
}

/**
 * Verify the current license and return its status. Cached for
 * LICENSE_CACHE_MS so hot paths (every host-create / user-create / deploy)
 * don't hit JWT verification every time.
 *
 * Force a refresh (e.g. after writing a new license file) with `{ force: true }`.
 */
export async function getLicenseStatus(
  opts: { force?: boolean; now?: Date } = {}
): Promise<LicenseStatus> {
  const now = opts.now ?? new Date();
  if (!opts.force && _ffLC.cachedStatus && Date.now() - _ffLC.cachedStatus.at < LICENSE_CACHE_MS) {
    return _ffLC.cachedStatus.status;
  }
  const status = await computeStatus(now);
  _ffLC.cachedStatus = { at: Date.now(), status };
  return status;
}

async function computeStatus(now: Date): Promise<LicenseStatus> {
  const token = readLicenseToken();
  if (!token) {
    return {
      kind: 'missing',
      reason: 'FF_LICENSE_KEY is not set and /etc/ff-admin/license.key is empty.',
    };
  }
  return verifyLicenseTokenString(token, now);
}

/**
 * v0.0.50 — verify an arbitrary license-JWT string without persisting it
 * anywhere. Used by the rotate-license endpoint to validate the operator's
 * pasted JWT before writing it to disk. Same code path as computeStatus()
 * for any token that's already been read from FF_LICENSE_KEY / file.
 */
export async function verifyLicenseTokenString(
  token: string,
  now: Date = new Date(),
): Promise<LicenseStatus> {
  let keys: CryptoKey[];
  try {
    keys = await getPublicKeys();
  } catch (err) {
    return { kind: 'invalid', reason: (err as Error).message };
  }

  // Try each pinned pubkey in turn. First one that yields a valid signature
  // wins — admin embeds both the offline production key and the WECO trial
  // key so trial-tier and paid licenses both verify here without per-host
  // configuration. The kid header is informational; we don't trust it for
  // key selection because that would invite kid-spoof attacks.
  let payload: JWTPayload | null = null;
  let lastErr: Error | null = null;
  for (const key of keys) {
    try {
      const result = await jwtVerify(token, key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: [ALG],
        // We do our own exp handling so grace-period logic works.
        clockTolerance: '30s',
        currentDate: now,
      });
      payload = result.payload;
      break;
    } catch (err) {
      lastErr = err as Error;
    }
  }
  if (!payload) {
    // jose throws on expired tokens too. Distinguish expired-but-signature-valid
    // from truly invalid by re-verifying without exp enforcement against each key.
    for (const key of keys) {
      try {
        const result = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUDIENCE,
          algorithms: [ALG],
          currentDate: new Date(0),
        });
        payload = result.payload;
        break;
      } catch (err) {
        lastErr = err as Error;
      }
    }
  }
  if (!payload) {
    return {
      kind: 'invalid',
      reason: `Signature or claims mismatch: ${lastErr?.message ?? 'no pinned key matched'}`,
    };
  }

  if (!isValidPayload(payload)) {
    return { kind: 'invalid', reason: 'License payload is missing required fields.' };
  }

  const entitlements = toEntitlements(payload);
  const ms = entitlements.expires_at.getTime() - now.getTime();
  if (ms >= 0) return { kind: 'active', entitlements };
  if (-ms <= GRACE_MS) {
    return {
      kind: 'grace',
      entitlements,
      grace_ends_at: new Date(entitlements.expires_at.getTime() + GRACE_MS),
    };
  }
  return { kind: 'expired', entitlements };
}

/**
 * Throw if the caller is not permitted to perform a *write* operation. Used
 * as the canonical gate at the top of API handlers for mutating actions.
 *
 * Policy:
 *   - active / grace → allowed.
 *   - missing / invalid / expired → blocked.
 *
 * `missing` and `invalid` block even read-only bootstrap writes so a customer
 * can't silently run without a license at all. `expired` (past grace) blocks
 * new writes but does not unmount existing data — host VMs keep serving.
 */
export async function requireLicenseForWrite(): Promise<LicenseEntitlements> {
  const status = await getLicenseStatus();
  switch (status.kind) {
    case 'active':
    case 'grace':
      return status.entitlements;
    case 'missing':
      throw new LicenseRequiredError('no_license', status.reason);
    case 'invalid':
      throw new LicenseRequiredError('invalid_license', status.reason);
    case 'expired':
      throw new LicenseRequiredError(
        'expired_license',
        `License ${status.entitlements.license_id} expired on ${status.entitlements.expires_at.toISOString()} (past 14-day grace).`
      );
  }
}

/**
 * Entitlement check — verifies a named feature is included in the license.
 * Call from gates like `/api/audit/export` or `/api/settings/branding`.
 */
export async function requireFeature(feature: string): Promise<LicenseEntitlements> {
  const ent = await requireLicenseForWrite();
  if (!ent.features.includes(feature)) {
    throw new LicenseRequiredError(
      'feature_not_licensed',
      `Feature "${feature}" is not included in this license (customer ${ent.customer_name}).`
    );
  }
  return ent;
}

/**
 * Enforce numeric entitlement (max_hosts, max_admin_users). Caller passes
 * the current count; this throws if adding one more would exceed the cap.
 */
export async function requireCapacity(
  kind: 'max_hosts' | 'max_admin_users',
  currentCount: number
): Promise<LicenseEntitlements> {
  const ent = await requireLicenseForWrite();
  const cap = ent[kind];
  if (currentCount >= cap) {
    throw new LicenseRequiredError(
      'capacity_exceeded',
      `License allows ${cap} ${kind === 'max_hosts' ? 'host VMs' : 'admin users'} (customer ${ent.customer_name}); current=${currentCount}.`
    );
  }
  return ent;
}

export class LicenseRequiredError extends Error {
  readonly code:
    | 'no_license'
    | 'invalid_license'
    | 'expired_license'
    | 'feature_not_licensed'
    | 'capacity_exceeded';

  constructor(code: LicenseRequiredError['code'], message: string) {
    super(message);
    this.name = 'LicenseRequiredError';
    this.code = code;
  }
}

/**
 * Test-only: drop the in-process cache so a newly-written license file is
 * picked up before LICENSE_CACHE_MS elapses.
 */
export function clearLicenseCache(): void {
  _ffLC.cachedStatus = null;
  _ffLC.cachedKeys = null;
  _ffLC.cachedLicenseSig = null;
}

/* ────────────────────────────────────────────────────────────────────────
 * v0.1.0 — license-bound KEK plumbing.
 *
 * The crypto layer (lib/crypto.ts) is sync — historically it just read
 * MASTER_SECRET out of env and returned a 32-byte buffer. v0.1.0 makes the
 * effective KEK depend on the active license's signature bytes, which means
 * the crypto layer needs sync access to those bytes. JWT verification is
 * async (jose.jwtVerify), so we cache the verified signature in module
 * state at server boot via `loadLicenseSignature()` and let crypto pull
 * from the cache via `getLicenseSignatureBytes()`.
 *
 * Why the JWT signature: it's 64 bytes from a verified Ed25519 JWT — high
 * entropy, deterministic per license, changes on every license rotation.
 * License rotation deliberately rekeys every encrypted row (rotate route
 * does this transactionally), so a stale cache is impossible inside a
 * given admin process: rotate writes the new license to disk, calls
 * `loadLicenseSignature({force: true})` to refresh the cache, then the
 * rekey runs against the new signature.
 *
 * On boot: instrumentation.ts calls loadLicenseSignature() before the
 * server accepts requests; without a valid license, the boot hook throws
 * and Next.js fails fast — no crypto operations are attempted.
 * ──────────────────────────────────────────────────────────────────────── */

// (cachedLicenseSig moved into _ffLC above to survive Turbopack chunk splits.)

/**
 * Pre-load and cache the signature bytes from the current license JWT.
 *
 * Call from instrumentation.ts at server boot, and from the rotate route
 * after writing a new JWT to disk. Throws LicenseRequiredError when the
 * license is missing / invalid / expired — caller decides whether to
 * shut the server down (boot path) or surface 402 (rotate path).
 *
 * Returns the 64-byte signature for callers that want it immediately
 * (e.g. rotate's pre-rekey step). Subsequent sync getLicenseSignatureBytes()
 * calls return the cached buffer.
 */
export async function loadLicenseSignature(opts: { force?: boolean } = {}): Promise<Buffer> {
  if (opts.force) _ffLC.cachedLicenseSig = null;
  if (_ffLC.cachedLicenseSig) return _ffLC.cachedLicenseSig;
  // Force a fresh status compute so we don't accept a stale "active" cache
  // when the operator just rotated the JWT under us. requireLicenseForWrite
  // throws on missing/invalid/expired with the right LicenseRequiredError code.
  const status = await getLicenseStatus({ force: true });
  switch (status.kind) {
    case 'missing':
      throw new LicenseRequiredError('no_license', status.reason);
    case 'invalid':
      throw new LicenseRequiredError('invalid_license', status.reason);
    case 'expired':
      throw new LicenseRequiredError(
        'expired_license',
        `License ${status.entitlements.license_id} expired on ${status.entitlements.expires_at.toISOString()} (past 14-day grace).`,
      );
    case 'active':
    case 'grace':
      break;
  }
  const token = readLicenseToken();
  if (!token) {
    // Should be unreachable — getLicenseStatus already returned active/grace,
    // which means the token was non-null inside computeStatus. Re-check
    // anyway so we never cache a fake signature.
    throw new LicenseRequiredError('no_license', 'license token disappeared between verify and read');
  }
  const segs = token.split('.');
  if (segs.length !== 3) {
    throw new LicenseRequiredError('invalid_license', 'JWT structure is not header.payload.signature');
  }
  const sig = Buffer.from(segs[2], 'base64url');
  // Ed25519 signatures are exactly 64 bytes. A different length means we're
  // looking at a non-Ed25519 token (HS256, RS256, …) and refusing to derive
  // a KEK from it is the right call — the KEK becomes guessable if the
  // signature space is small or compressible.
  if (sig.length !== 64) {
    throw new LicenseRequiredError(
      'invalid_license',
      `JWT signature is ${sig.length} bytes; license-bound KEK requires Ed25519 (64-byte signature).`,
    );
  }
  _ffLC.cachedLicenseSig = sig;
  return sig;
}

/**
 * Sync access to the cached license signature. Throws if `loadLicenseSignature`
 * has not run yet (or threw at boot). The crypto layer calls this from
 * `getEffectiveKek(2)`.
 */
export function getLicenseSignatureBytes(): Buffer {
  if (!_ffLC.cachedLicenseSig) {
    throw new LicenseRequiredError(
      'no_license',
      'license signature not loaded — call loadLicenseSignature() at server boot or after rotate.',
    );
  }
  return _ffLC.cachedLicenseSig;
}

/** Test-only: drop the cached signature so the next sync access throws. */
export function _clearLicenseSignature(): void {
  _ffLC.cachedLicenseSig = null;
}

/**
 * Pull the 64-byte Ed25519 signature out of a JWT string without touching
 * the cache. Used by the rotate route: pre-compute the *new* license's KEK
 * before any state on disk changes, so the rekey transaction can move every
 * row from old-license-KEK to new-license-KEK in one pass.
 *
 * Caller is expected to have already verified the JWT signature (e.g. via
 * `verifyLicenseTokenString`) — this helper just extracts the bytes from a
 * JWT that's structurally well-formed.
 */
export function extractLicenseSignatureFromToken(token: string): Buffer {
  const segs = token.split('.');
  if (segs.length !== 3) {
    throw new LicenseRequiredError(
      'invalid_license',
      'JWT structure is not header.payload.signature',
    );
  }
  const sig = Buffer.from(segs[2], 'base64url');
  if (sig.length !== 64) {
    throw new LicenseRequiredError(
      'invalid_license',
      `JWT signature is ${sig.length} bytes; license-bound KEK requires Ed25519 (64-byte signature).`,
    );
  }
  return sig;
}
