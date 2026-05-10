/**
 * v0.0.15 — `.orxsite` export / import format.
 *
 *
 * Wire layout (big-endian, one byte unless noted):
 *
 *    0..3    'ORX\x01'   magic bytes
 *    4       0x01        format version
 *    5..36   HMAC-SHA256(payload_gz, derived_key)  32 bytes
 *    37..40  uint32 payload_gz length
 *    41..end payload_gz (gzip-compressed JSON)
 *
 * The HMAC key is derived from the licensor's Ed25519 public key — the
 * same key every admin instance of the product embeds at build time. So
 * any admin instance with the same product can VERIFY the HMAC; the
 * signature is product-tied, not install-tied.
 *
 * What keeps Customer A's export from being imported on Customer B's
 * admin is NOT the HMAC (it would verify) — it's the `customer_id`
 * claim inside the payload. On import we compare against the current
 * license's `customer_id` (sub claim minus the `customer:` prefix);
 * mismatch -> 403. This means:
 *   - a customer can move exports between their own dev/prod admin
 *     instances (same licensor pubkey, same customer_id)
 *   - a competitor's tool with a different embedded pubkey reads the
 *     file but can't make a matching HMAC (different derived key)
 *   - a customer can't restore another customer's site even if the
 *     file leaks
 *
 * Security posture: this is a POLITE gate, same tier as the license
 * check itself. A determined attacker with source access can remove it.
 * Real enforcement is legal (FSL licence §Permitted Purpose forbids
 * unlocking the format outside our tooling; MSA §x forbids using
 * exports of a different customer's installation).
 */

import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { SiteConfig } from '@/types/blocks';
import { requireLicenseForWrite, type LicenseEntitlements } from './license';

const MAGIC = Buffer.from('ORX\x01', 'binary');
const FORMAT_VERSION = 0x01;
const HMAC_LEN = 32;

export interface ExportPayload {
  license_id: string;
  customer_id: string;
  exported_at: string;
  host_label: string;
  slug: string;
  config: SiteConfig;
}

/**
 * Build a `.orxsite` buffer from a site's config + license context.
 */
export function encodeOrxsite(
  payload: Omit<ExportPayload, 'exported_at'>,
): Buffer {
  const full: ExportPayload = { ...payload, exported_at: new Date().toISOString() };
  const json = JSON.stringify(full);
  const gz = gzipSync(Buffer.from(json, 'utf8'));
  const key = deriveHmacKey();
  const mac = createHmac('sha256', key).update(gz).digest();
  const len = Buffer.alloc(4);
  len.writeUInt32BE(gz.byteLength, 0);
  return Buffer.concat([MAGIC, Buffer.from([FORMAT_VERSION]), mac, len, gz]);
}

export interface DecodeResult {
  ok: true;
  payload: ExportPayload;
}
export interface DecodeError {
  ok: false;
  reason:
    | 'bad_magic'
    | 'unknown_version'
    | 'too_short'
    | 'length_mismatch'
    | 'hmac_mismatch'
    | 'bad_gzip'
    | 'bad_json'
    | 'missing_fields';
  detail?: string;
}

export function decodeOrxsite(buf: Buffer): DecodeResult | DecodeError {
  if (buf.byteLength < 41) return { ok: false, reason: 'too_short' };
  if (!buf.subarray(0, 4).equals(MAGIC)) return { ok: false, reason: 'bad_magic' };
  const version = buf[4];
  if (version !== FORMAT_VERSION) {
    return { ok: false, reason: 'unknown_version', detail: `got ${version}` };
  }
  const mac = buf.subarray(5, 5 + HMAC_LEN);
  const gzLen = buf.readUInt32BE(5 + HMAC_LEN);
  const gzStart = 5 + HMAC_LEN + 4;
  if (buf.byteLength !== gzStart + gzLen) {
    return {
      ok: false,
      reason: 'length_mismatch',
      detail: `declared ${gzLen}, actual ${buf.byteLength - gzStart}`,
    };
  }
  const gz = buf.subarray(gzStart, gzStart + gzLen);
  const expected = createHmac('sha256', deriveHmacKey()).update(gz).digest();
  if (!timingSafeEqual(mac, expected)) {
    return { ok: false, reason: 'hmac_mismatch' };
  }
  let raw: Buffer;
  try {
    raw = gunzipSync(gz);
  } catch (err) {
    return { ok: false, reason: 'bad_gzip', detail: (err as Error).message };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch (err) {
    return { ok: false, reason: 'bad_json', detail: (err as Error).message };
  }
  if (!isExportPayload(parsed)) {
    return { ok: false, reason: 'missing_fields' };
  }
  return { ok: true, payload: parsed };
}

/** Current admin's HMAC key = HMAC-SHA256("orx-export-v1", SHA256(pubkey)). */
function deriveHmacKey(): Buffer {
  // Re-read the same embedded pubkey that admin/src/lib/license.ts uses.
  // Release builds have a real PEM baked in; dev builds can set
  // FF_LICENSE_PUBLIC_KEY_OVERRIDE in .env — we defer to that so exports
  // can be produced and verified in dev too.
  const pem =
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE ??
    `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAREPLACE_AT_INITIAL_KEYGEN_REPLACE_AT_INITIAL_KEYGEN=
-----END PUBLIC KEY-----`;
  const digest = createHash('sha256').update(pem).digest();
  return createHmac('sha256', digest).update('orx-export-v1').digest();
}

function isExportPayload(v: unknown): v is ExportPayload {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.license_id === 'string' &&
    typeof o.customer_id === 'string' &&
    typeof o.exported_at === 'string' &&
    typeof o.host_label === 'string' &&
    typeof o.slug === 'string' &&
    !!o.config &&
    typeof o.config === 'object'
  );
}

/**
 * Resolve the current license's customer_id (the stable kebab-case id the
 * licensor issued) from the active entitlements.
 *
 * v0.0.99 — this is now a write-gated call: missing / invalid / expired
 * license throws LicenseRequiredError (matching the rest of the gated
 * surface). Callers wrap in try/catch and surface 402 with `{ error:
 * code, detail: message }` — same shape as `api/admin/users/route.ts`.
 *
 * Returns null only when the license is valid but the JWT can't be parsed
 * for `sub` / `customer:` prefix (legacy token format). That's a config
 * bug, not a license-state issue, so it doesn't deserve the LicenseRequired
 * code.
 */
export async function currentLicenseContext(): Promise<{
  license_id: string;
  customer_id: string;
  entitlements: LicenseEntitlements;
} | null> {
  const entitlements = await requireLicenseForWrite();
  // customer_id is not a top-level claim — it's encoded into `sub` as
  // `customer:<id>`. The JWT verifier doesn't expose `sub` on the
  // entitlements object today; re-derive here using a short-cut: we
  // know issue-license.ts sets `--customer-id` which becomes the sub
  // suffix. Until we widen LicenseEntitlements to include it, parse
  // from the embedded token. TODO: plumb through properly.
  // NB: `??` only coalesces null/undefined. The admin's .env always sets
  // FF_LICENSE_KEY="" (empty string) per install.sh, which is a truthy
  // falsy combo for `??` but a legitimate "not set" signal — fall through
  // to the file-backed read in that case.
  const envToken = process.env.FF_LICENSE_KEY?.trim();
  const token = envToken && envToken.length > 0 ? envToken : readFromFile();
  if (!token) return null;
  // JWT payload is base64url between the two dots.
  const segs = token.split('.');
  if (segs.length !== 3) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(segs[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    ) as { sub?: string };
    const sub = payload.sub ?? '';
    const customer_id = sub.startsWith('customer:') ? sub.slice('customer:'.length) : '';
    if (!customer_id) return null;
    return {
      license_id: entitlements.license_id,
      customer_id,
      entitlements,
    };
  } catch {
    return null;
  }
}

function readFromFile(): string | null {
  try {
    // Lazy require to keep this module edge-friendly.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs') as typeof import('node:fs');
    const path = process.env.FF_LICENSE_FILE ?? '/etc/ff-admin/license.key';
    if (!fs.existsSync(path)) return null;
    const s = fs.readFileSync(path, 'utf8').trim();
    return s.length > 0 ? s : null;
  } catch {
    return null;
  }
}
