import { createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from './db';

/**
 * F-01 — SSH host key verification.
 *
 * Every outbound SSH (ssh.ts, tunnel.ts, backup.ts) passes a `hostVerifier`
 * callback to ssh2. The callback receives the raw public-key blob the server
 * presented and must return `true` to accept it, `false` to abort the
 * handshake.
 *
 * Two modes:
 *
 *   - TOFU (trust-on-first-use): when the HostVM row has no stored
 *     fingerprint we accept the key and stash its SHA-256 fingerprint in the
 *     DB so subsequent connects can compare. This happens exactly once, on
 *     first successful provisioning SSH.
 *
 *   - STRICT: when a fingerprint is already stored we hash the presented key
 *     and compare with `timingSafeEqual`. Any mismatch fails closed.
 *
 * Fingerprint format is the OpenSSH-style base64-encoded SHA-256 of the raw
 * key blob, i.e.  "SHA256:<base64 no padding>"  (matches `ssh-keygen -lf`).
 */

export interface VerifyOutcome {
  /** True when this connect succeeded the host-key check (accept or TOFU). */
  accepted: boolean;
  /** Fingerprint of the presented key, if we computed one. */
  fingerprint: string | null;
  /** True when this connect stored a new fingerprint (TOFU). */
  captured: boolean;
  /** Set when the check refused the connection. */
  reason?: string;
}

export function computeFingerprint(keyBlob: Buffer): string {
  const h = createHash('sha256').update(keyBlob).digest();
  return 'SHA256:' + h.toString('base64').replace(/=+$/, '');
}

function bufEq(a: string, b: string): boolean {
  const A = Buffer.from(a, 'utf8');
  const B = Buffer.from(b, 'utf8');
  if (A.length !== B.length) return false;
  return timingSafeEqual(A, B);
}

/**
 * Build a `hostVerifier` (ssh2's callback) bound to this hostId.
 *
 * The returned object also exposes the recorded outcome so the caller can
 * persist a TOFU'd fingerprint AFTER a successful connect — doing it inside
 * the verifier would require `await`ing Prisma from a sync callback.
 *
 *   const gate = await buildHostVerifier(hostId);
 *   ssh.connect({ ..., hostVerifier: gate.verifier });
 *   await gate.persist();  // no-op unless captured
 */
export async function buildHostVerifier(hostId: string): Promise<{
  verifier: (keyBlob: Buffer) => boolean;
  /** Must be called after a successful connect so we can persist a TOFU capture. */
  persist: () => Promise<VerifyOutcome>;
  outcome: () => VerifyOutcome;
}> {
  const row = await prisma.hostVM.findUnique({
    where: { id: hostId },
    select: { host_key_fingerprint: true },
  });
  const stored = row?.host_key_fingerprint ?? null;
  const state: VerifyOutcome = { accepted: false, fingerprint: null, captured: false };

  const verifier = (keyBlob: Buffer): boolean => {
    const fp = computeFingerprint(keyBlob);
    state.fingerprint = fp;
    if (!stored) {
      // TOFU: accept now, remember so persist() can write the row.
      state.accepted = true;
      state.captured = true;
      return true;
    }
    if (bufEq(stored, fp)) {
      state.accepted = true;
      return true;
    }
    state.accepted = false;
    state.reason = `host_key_mismatch expected=${stored} got=${fp}`;
    return false;
  };

  const persist = async (): Promise<VerifyOutcome> => {
    if (state.captured && state.fingerprint) {
      await prisma.hostVM.update({
        where: { id: hostId },
        data: { host_key_fingerprint: state.fingerprint },
      });
    }
    return state;
  };

  return { verifier, persist, outcome: () => state };
}

/**
 * Wrapper for callers that aren't bound to a DB row yet (e.g. provisioner's
 * initial SSH where we already have the hostId but want TOFU logic). Reuses
 * the same helper.
 */
export async function verifyAndRecord(
  hostId: string
): Promise<{
  verifier: (keyBlob: Buffer) => boolean;
  persist: () => Promise<VerifyOutcome>;
}> {
  const g = await buildHostVerifier(hostId);
  return { verifier: g.verifier, persist: g.persist };
}
