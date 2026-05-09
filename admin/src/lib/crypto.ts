import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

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

function getMasterKey(version: number): Buffer {
  return getMasterKeySync(version);
}

/**
 * Encrypt plaintext bound to an AAD (host.id). Returns base64url string.
 * `keyVersion` is stored in the row; pass it to `decryptJson` later.
 */
export function encrypt(plaintext: string, aad: string, keyVersion = 1): string {
  const key = getMasterKey(keyVersion);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const version = Buffer.from([VERSION_BYTE]);
  return Buffer.concat([version, iv, tag, ct]).toString('base64url');
}

export function decrypt(blob: string, aad: string, keyVersion = 1): string {
  const key = getMasterKey(keyVersion);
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
