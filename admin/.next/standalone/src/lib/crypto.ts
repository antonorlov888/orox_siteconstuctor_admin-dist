import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Envelope encryption for per-row secrets.
 *
 *   plaintext --> AES-256-GCM(key=masterKey, iv=random12, aad=hostId) --> blob
 *
 * Stored ciphertext is a single base64-url string with layout:
 *
 *   [1 byte version] [12 byte IV] [16 byte auth tag] [N bytes ciphertext]
 *
 * `version` allows future master-key rotation: callers should always pass the
 * HostVM.key_version when decrypting, and we compare against the version byte.
 *
 * The MASTER_SECRET env var is 32 bytes of hex (64 chars). Rotation strategy
 * (Phase 2): add a second env MASTER_SECRET_2, bump MASTER_KEY_VERSION on new
 * rows, keep old master secret available to decrypt old rows, background job
 * re-encrypts with new version.
 */

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;
const VERSION_BYTE = 0x01;

// P2.3 — pluggable master-secret provider. The file provider preserves
// Phase 1 behaviour byte-for-byte (read MASTER_SECRET env var, decode hex);
// vault/aws-kms/gcp-kms/env-cmd are wired through lib/master-secret.ts but
// the sync call site (encrypt/decrypt) only supports 'file' today —
// migration to async happens in Phase 2 once we audit every call site.
import { getMasterKeySync } from './master-secret';
import { getLicenseSignatureBytes } from './license';

/**
 * v0.1.0 KEK info-tag for HKDF. Bumping it (e.g. 'ff-admin-kek-v2') invalidates
 * every existing v=2+ row, so don't change the literal without writing a
 * migration the same way v1 → v2 was migrated.
 */
const KEK_INFO_V2 = Buffer.from('ff-admin-kek-v1', 'utf8');
const KEK_LEN = 32;

/**
 * v0.1.0 license-bound KEK.
 *
 *   v=1 → raw MASTER_SECRET (Phase 1 behaviour, kept for back-compat with
 *         rows that haven't been migrated yet).
 *   v=2 → HKDF-SHA256(ikm = license_jwt_signature_bytes,
 *                     salt = MASTER_SECRET,
 *                     info = "ff-admin-kek-v1",
 *                     length = 32).
 *
 * Strip the license JWT and v=2 rows are unreadable: signature bytes can't
 * be reconstructed from the disk dump alone, so the bypassed install has no
 * host SSH keys, no bearer tokens, no operator credentials — everything
 * encrypted at rest is dead data without a matching license.
 *
 * Pure local math, no network, fully bank-auditable. License signature is
 * 64 bytes from a verified Ed25519 JWT (loaded at server boot via
 * `loadLicenseSignature()` and cached in module state on the license module).
 */
export function getEffectiveKek(version: number): Buffer {
  if (version === 1) {
    return getMasterKeySync(1);
  }
  if (version === 2) {
    return deriveKekV2FromSig(getLicenseSignatureBytes());
  }
  throw new Error(`crypto: unknown KEK version ${version} (expected 1 or 2)`);
}

/**
 * Same HKDF derivation as `getEffectiveKek(2)` but takes the license
 * signature as an argument instead of pulling it from the module cache. The
 * license-rotate route uses this to encrypt under the *new* license's KEK
 * before swapping the cached signature — so the in-flight transaction can
 * decrypt rows under the OLD KEK and re-encrypt under the NEW KEK without
 * a race window where the cache and the file disagree.
 */
export function deriveKekV2FromSig(licenseSig: Buffer): Buffer {
  if (licenseSig.length !== 64) {
    throw new Error(
      `crypto: license signature must be 64 bytes (Ed25519); got ${licenseSig.length}`,
    );
  }
  const masterKey = getMasterKeySync(1);
  const ab = hkdfSync('sha256', licenseSig, masterKey, KEK_INFO_V2, KEK_LEN);
  return Buffer.from(ab);
}

/**
 * Encrypt with an explicit raw KEK. Bypasses the version → KEK lookup so
 * callers (rotation rekey) can pre-compute the new KEK from the candidate
 * JWT's signature and re-wrap rows in one pass.
 *
 * The on-disk blob layout is identical to `encrypt()` — same VERSION_BYTE
 * prefix, same IV / tag / ct ordering. Callers supply the version byte
 * separately so we don't accidentally tag a v=2 blob as v=1.
 */
export function encryptWithKek(
  plaintext: string,
  aad: string,
  kek: Buffer,
  versionByte: number = VERSION_BYTE,
): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, kek, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const version = Buffer.from([versionByte]);
  return Buffer.concat([version, iv, tag, ct]).toString('base64url');
}

export function decryptWithKek(blob: string, aad: string, kek: Buffer): string {
  const buf = Buffer.from(blob, 'base64url');
  if (buf.length < 1 + IV_LEN + TAG_LEN + 1) {
    throw new Error('ciphertext too short');
  }
  const iv = buf.subarray(1, 1 + IV_LEN);
  const tag = buf.subarray(1 + IV_LEN, 1 + IV_LEN + TAG_LEN);
  const ct = buf.subarray(1 + IV_LEN + TAG_LEN);
  const decipher = createDecipheriv(ALGO, kek, iv, { authTagLength: TAG_LEN });
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString('utf8');
}

/**
 * Encrypt plaintext bound to an AAD (host.id). Returns base64url string.
 * `keyVersion` is stored in the row; pass it to `decryptJson` later.
 */
export function encrypt(plaintext: string, aad: string, keyVersion = 1): string {
  const key = getEffectiveKek(keyVersion);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const version = Buffer.from([VERSION_BYTE]);
  return Buffer.concat([version, iv, tag, ct]).toString('base64url');
}

export function decrypt(blob: string, aad: string, keyVersion = 1): string {
  const key = getEffectiveKek(keyVersion);
  const buf = Buffer.from(blob, 'base64url');
  if (buf.length < 1 + IV_LEN + TAG_LEN + 1) {
    throw new Error('ciphertext too short');
  }
  const version = buf[0];
  if (version !== VERSION_BYTE) {
    throw new Error(`unknown ciphertext version: ${version}`);
  }
  const iv = buf.subarray(1, 1 + IV_LEN);
  const tag = buf.subarray(1 + IV_LEN, 1 + IV_LEN + TAG_LEN);
  const ct = buf.subarray(1 + IV_LEN + TAG_LEN);
  const decipher = createDecipheriv(ALGO, key, iv, { authTagLength: TAG_LEN });
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString('utf8');
}

// Typed wrappers for JSON credentials. Discriminated union so callers must
// branch on auth_type before reading key/password (TS narrows correctly).
//
// v0.0.74 — added the 'password' variant for VyOS-routed customers where
// outbound SSH on 22 is blocked and only username+password+alt-port is
// available. ssh_port is stored on HostVM (not in this blob).
export type HostCredentials =
  | { ssh_user: string; auth_type: 'key'; key: string }
  | { ssh_user: string; auth_type: 'password'; password: string };

export function encryptJson<T>(obj: T, aad: string, keyVersion = 1): string {
  return encrypt(JSON.stringify(obj), aad, keyVersion);
}

export function decryptJson<T>(blob: string, aad: string, keyVersion = 1): T {
  return JSON.parse(decrypt(blob, aad, keyVersion)) as T;
}

/** Cryptographic random hex, default 32 bytes (bearer-token size). */
export function randomHex(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}
