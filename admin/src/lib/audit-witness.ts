/**
 * v0.0.32 — Ed25519 chain witness for AuditEvent.
 *
 * Threat addressed (auditor's #12): in v0.0.31, an attacker with
 * DATABASE_URL + FF_AUDIT_SECRET (one .env leak) could rewrite history,
 * recompute every HMAC, and the verifier would say "chain OK". The
 * witness signature is a second, independent signature on each row's
 * chain head; without the witness PRIVATE key the attacker cannot
 * forge it. The verifier checks both HMAC AND witness signature.
 *
 * Key custody:
 *   - The witness PUBLIC key is bundled into the release tarball at
 *     `admin/keys/audit-witness.pub.ed25519` so any external auditor
 *     can validate signatures with `npm run audit:verify` and zero
 *     access to operator infrastructure.
 *   - The witness PRIVATE key MUST live somewhere FF_AUDIT_SECRET does
 *     NOT. Recommended: a YubiHSM, AWS KMS asymmetric Sign API, GCP KMS
 *     ASYMMETRIC_SIGN, or an offline air-gapped USB. The runtime loads
 *     it via FF_AUDIT_WITNESS_KEY, which can be:
 *       file:/etc/ff-admin/audit-witness.key            — local file (least secure)
 *       env:FF_AUDIT_WITNESS_KEY_PEM                    — env var (testing)
 *       aws-kms:arn:aws:kms:…:key/abc-def               — AWS KMS Sign API
 *       gcp-kms:projects/…/cryptoKeyVersions/1          — GCP KMS asymmetric sign
 *       vault:transit/keys/audit-witness                — HashiCorp Vault Transit
 *
 * Sealed-mode behavior (v0.0.32):
 *   - If FF_AUDIT_WITNESS_REQUIRED=1, audit() refuses to write a row
 *     whose witness_sig comes back empty. Useful for banks that need
 *     dual-control on the chain head.
 *   - Default behavior: best-effort signing — if the witness key is
 *     unreachable, the row is still written with witness_sig=NULL and
 *     a sentinel audit event is emitted recording the gap. The verifier
 *     reports the gap as "unsigned" but does not abort.
 */

import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';

export interface WitnessSignature {
  /** base64url Ed25519 signature, or '' if signing was unavailable. */
  sig: string;
  /** Stable identifier for the key that produced sig (e.g., 'kms:abc123'). */
  keyId: string;
}

/**
 * Build the bytes that the witness signs:
 *   "auditv1|" + chain_seq + "|" + prev_mac + "|" + mac
 * - prefix domain-separates from any other Ed25519 use
 * - chain_seq prevents reordering attacks
 * - mac binds the row content
 */
export function witnessPayload(chainSeq: bigint, prevMac: string, mac: string): Buffer {
  return Buffer.from(`auditv1|${chainSeq.toString()}|${prevMac}|${mac}`, 'utf8');
}

let cachedKey: { priv: KeyObject; keyId: string } | null = null;
let cachedKeyResolved = false;

/**
 * Load the witness private key from FF_AUDIT_WITNESS_KEY. Returns null if
 * not configured. Result is cached for process lifetime.
 *
 * Local file / env-var providers only in v0.0.32 — KMS providers are
 * pluggable through the master-secret architecture and ship in v0.0.33.
 */
function loadWitnessKey(): { priv: KeyObject; keyId: string } | null {
  if (cachedKeyResolved) return cachedKey;
  cachedKeyResolved = true;
  const ref = (process.env.FF_AUDIT_WITNESS_KEY ?? '').trim();
  if (!ref) {
    cachedKey = null;
    return null;
  }
  try {
    let pem: string;
    let keyId: string;
    if (ref.startsWith('file:')) {
      const path = ref.slice('file:'.length);
      // Lazy require to avoid bundling fs into edge runtime.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      pem = require('node:fs').readFileSync(path, 'utf8');
      keyId = `file:${require('node:path').basename(path)}`;
    } else if (ref.startsWith('env:')) {
      const varname = ref.slice('env:'.length);
      pem = (process.env[varname] ?? '').replace(/\\n/g, '\n');
      if (!pem) {
        console.error(`audit-witness: ${ref} is empty`);
        cachedKey = null;
        return null;
      }
      keyId = `env:${varname}`;
    } else if (
      ref.startsWith('aws-kms:') ||
      ref.startsWith('gcp-kms:') ||
      ref.startsWith('vault:') ||
      ref.startsWith('pkcs11:')
    ) {
      // v0.0.36 — KMS provider research note:
      // AWS KMS, GCP KMS asymmetric-sign do NOT natively support
      // Ed25519 (only ECDSA P-256/384, SM2, RSA-PSS, RSA-PKCS1).
      // To use KMS we must either:
      //   (a) store an Ed25519 keypair WRAPPED by KMS (so plaintext
      //       Ed25519 private exists in admin memory only at startup),
      //   (b) switch the witness signature to ECDSA-P256 (fully
      //       KMS-native), OR
      //   (c) use HashiCorp Vault Transit which supports Ed25519
      //       sign-without-export. v0.0.37 will land Vault Transit; the
      //       AWS/GCP path lands when we add ECDSA-P256 alongside Ed25519.
      console.error(
        `audit-witness: ${ref.split(':')[0]} provider ships in v0.0.37 ` +
          `(see lib/audit-witness.ts header for provider rollout plan). ` +
          `For v0.0.36 use file: or env: with the private key wrapped by your KMS.`,
      );
      cachedKey = null;
      return null;
    } else {
      console.error(`audit-witness: unsupported FF_AUDIT_WITNESS_KEY scheme: ${ref}`);
      cachedKey = null;
      return null;
    }
    const priv = createPrivateKey(pem);
    if (priv.asymmetricKeyType !== 'ed25519') {
      console.error(
        `audit-witness: key must be Ed25519, got ${priv.asymmetricKeyType ?? 'unknown'}`,
      );
      cachedKey = null;
      return null;
    }
    cachedKey = { priv, keyId };
    return cachedKey;
  } catch (err) {
    console.error('audit-witness: failed to load key:', (err as Error).message);
    cachedKey = null;
    return null;
  }
}

/**
 * Sign the chain head. Returns { sig: '', keyId: '' } when no witness key
 * is configured — caller decides whether to abort (sealed mode) or
 * accept an unsigned row.
 */
export function signWitness(
  chainSeq: bigint,
  prevMac: string,
  mac: string,
): WitnessSignature {
  const k = loadWitnessKey();
  if (!k) return { sig: '', keyId: '' };
  const payload = witnessPayload(chainSeq, prevMac, mac);
  const sigBuf = sign(null, payload, k.priv);
  return { sig: sigBuf.toString('base64url'), keyId: k.keyId };
}

/**
 * Verify a witness signature against a public key. Used by the verifier
 * CLI. publicKeyPem is loaded from `admin/keys/audit-witness.pub.ed25519`
 * (or any other auditor-supplied path).
 */
export function verifyWitness(
  publicKeyPem: string,
  chainSeq: bigint,
  prevMac: string,
  mac: string,
  sigB64u: string,
): boolean {
  if (!sigBmsg(sigB64u)) return false;
  try {
    const pub = createPublicKey(publicKeyPem);
    if (pub.asymmetricKeyType !== 'ed25519') return false;
    const payload = witnessPayload(chainSeq, prevMac, mac);
    return verify(null, payload, pub, Buffer.from(sigB64u, 'base64url'));
  } catch {
    return false;
  }
}

function sigBmsg(s: string | null | undefined): boolean {
  return typeof s === 'string' && s.length > 0;
}

/** Test/recovery: drop the cached key so reload picks up new env. */
export function _resetWitnessCache(): void {
  cachedKey = null;
  cachedKeyResolved = false;
}

/** Did the operator wire FF_AUDIT_WITNESS_REQUIRED=1? */
export function isWitnessRequired(): boolean {
  return process.env.FF_AUDIT_WITNESS_REQUIRED === '1';
}
