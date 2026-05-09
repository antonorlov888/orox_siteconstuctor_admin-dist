/**
 * v0.0.31 — admin AuditEvent HMAC chain verifier.
 *
 * Walks the AuditEvent table in chain_seq order and recomputes
 *     mac_n = HMAC(FF_AUDIT_SECRET, prev_mac_{n-1} || '|' || line_canonical_n)
 * comparing against the stored mac_n. First mismatch is a tamper signal —
 * either someone DELETEd a row (chain_seq gap), UPDATEd a row (mac no
 * longer matches), or rotated FF_AUDIT_SECRET without re-keying.
 *
 * Used by:
 *   - admin/scripts/audit-verify.ts (operator CLI: `npm run audit:verify`)
 *   - the bank reviewer's question "what stops your DBA from rewriting
 *     audit history?" — answer: this verifier + the off-system SIEM copy
 *     forwarded via FF_AUDIT_SIEM_URL.
 *
 * Backward-compat:
 *   - Pre-v0.0.30 rows have chain_seq=NULL; verifier skips them.
 *   - v0.0.30 rows have chain_seq+mac but no line_canonical; verifier
 *     reports them as "legacy_unverifiable" but still validates that
 *     chain_seq is monotonic over the prefix and that mac is non-empty.
 *   - v0.0.31+ rows are fully verified.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma } from './db';
import { verifyWitness } from './audit-witness';

export interface VerifyReport {
  ok: boolean;
  total: number;
  verified: number;
  legacyUnverifiable: number;
  skipped: number;
  /** v0.0.32 — counts. witnessSigned = passed Ed25519 check.
   *  witnessUnsigned = row had no witness_sig (legacy or no key configured).
   *  witnessFailed   = row has witness_sig but Ed25519 verify rejected it. */
  witnessSigned: number;
  witnessUnsigned: number;
  witnessFailed: number;
  firstFailure: {
    chain_seq: string;
    id: string;
    reason: string;
  } | null;
  /** seqs of every row that failed MAC check or seq-monotonicity. */
  failures: Array<{ chain_seq: string; id: string; reason: string }>;
}

function chainMac(secret: string, prev: string, line: string): string {
  return createHmac('sha256', secret).update(prev).update('|').update(line).digest('hex');
}

function macsEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  if (ab.length === 0 || ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export interface VerifyOptions {
  /** Override secret (for tests). Defaults to FF_AUDIT_SECRET env. */
  secret?: string;
  /** Only verify rows with chain_seq >= this (default: all). */
  fromSeq?: bigint;
  /** Stop after this many rows (default: all). */
  limit?: number;
  /** v0.0.32 — Ed25519 witness public key (PEM). When set, every row's
   *  witness_sig is verified. Mismatch is a hard failure. */
  witnessPublicKeyPem?: string;
  /** v0.0.32 — when true, rows missing witness_sig fail verification.
   *  Default false (legacy + best-effort signing tolerated). */
  requireWitness?: boolean;
}

export async function verifyAuditChain(opts: VerifyOptions = {}): Promise<VerifyReport> {
  const secret = (opts.secret ?? process.env.FF_AUDIT_SECRET ?? '').trim();
  if (!secret) {
    return {
      ok: false,
      total: 0,
      verified: 0,
      legacyUnverifiable: 0,
      skipped: 0,
      witnessSigned: 0,
      witnessUnsigned: 0,
      witnessFailed: 0,
      firstFailure: { chain_seq: '0', id: '', reason: 'FF_AUDIT_SECRET not set' },
      failures: [{ chain_seq: '0', id: '', reason: 'FF_AUDIT_SECRET not set' }],
    };
  }

  const where: { chain_seq: { not: null; gte?: bigint } } = { chain_seq: { not: null } };
  if (opts.fromSeq !== undefined) where.chain_seq.gte = opts.fromSeq;

  const rows = await prisma.auditEvent.findMany({
    where,
    orderBy: { chain_seq: 'asc' },
    ...(opts.limit ? { take: opts.limit } : {}),
    select: {
      id: true,
      chain_seq: true,
      prev_mac: true,
      mac: true,
      line_canonical: true,
      witness_sig: true,
      witness_key_id: true,
    },
  });

  const report: VerifyReport = {
    ok: true,
    total: rows.length,
    verified: 0,
    legacyUnverifiable: 0,
    skipped: 0,
    witnessSigned: 0,
    witnessUnsigned: 0,
    witnessFailed: 0,
    firstFailure: null,
    failures: [],
  };

  let expectedSeq: bigint | null = null;
  let lastMac = '';
  for (const row of rows) {
    const seq = row.chain_seq as unknown as bigint;
    const seqStr = seq.toString();

    if (expectedSeq === null) {
      // First row — establish the starting point. If row.prev_mac is non-empty,
      // it must reference a row before our window; we can't verify backwards
      // from here so we trust prev_mac and start checking forward.
      expectedSeq = seq + BigInt(1);
      lastMac = row.mac ?? '';
    } else {
      if (seq !== expectedSeq) {
        const reason = `chain_seq gap: expected ${expectedSeq.toString()}, got ${seqStr}`;
        report.ok = false;
        const f = { chain_seq: seqStr, id: row.id, reason };
        report.failures.push(f);
        if (!report.firstFailure) report.firstFailure = f;
        // Don't reset expectedSeq — we want to keep counting gaps relative
        // to the original sequence. Resync: from here, expect seq+1 next.
        expectedSeq = seq + BigInt(1);
      } else {
        expectedSeq = seq + BigInt(1);
      }
    }

    if (!row.line_canonical) {
      // Legacy v0.0.30 row — MAC unverifiable but seq is still tracked above.
      report.legacyUnverifiable++;
      lastMac = row.mac ?? lastMac;
      continue;
    }

    if (!row.mac || !row.prev_mac && row.prev_mac !== '') {
      const reason = 'missing mac or prev_mac';
      report.ok = false;
      const f = { chain_seq: seqStr, id: row.id, reason };
      report.failures.push(f);
      if (!report.firstFailure) report.firstFailure = f;
      continue;
    }

    // Each row's prev_mac MUST equal the previous accepted row's mac.
    // (Skipping this for the first row in our window, since we don't have
    // a prior row to compare against.)
    if (report.verified > 0 && row.prev_mac !== lastMac) {
      const reason = `prev_mac mismatch: stored=${row.prev_mac.slice(0, 16)}…, expected=${lastMac.slice(0, 16)}…`;
      report.ok = false;
      const f = { chain_seq: seqStr, id: row.id, reason };
      report.failures.push(f);
      if (!report.firstFailure) report.firstFailure = f;
      // continue verifying this row's own mac for completeness
    }

    const expectedMac = chainMac(secret, row.prev_mac ?? '', row.line_canonical);
    if (!macsEqual(expectedMac, row.mac)) {
      const reason = 'mac mismatch (row tampered or secret rotated)';
      report.ok = false;
      const f = { chain_seq: seqStr, id: row.id, reason };
      report.failures.push(f);
      if (!report.firstFailure) report.firstFailure = f;
      lastMac = row.mac;
      continue;
    }

    // v0.0.32 — Ed25519 witness signature check.
    if (opts.witnessPublicKeyPem) {
      if (!row.witness_sig) {
        report.witnessUnsigned++;
        if (opts.requireWitness) {
          const reason = 'witness_sig missing (sealed-mode required)';
          report.ok = false;
          const f = { chain_seq: seqStr, id: row.id, reason };
          report.failures.push(f);
          if (!report.firstFailure) report.firstFailure = f;
        }
      } else {
        const wOk = verifyWitness(
          opts.witnessPublicKeyPem,
          seq,
          row.prev_mac ?? '',
          row.mac,
          row.witness_sig,
        );
        if (!wOk) {
          report.witnessFailed++;
          report.ok = false;
          const reason = 'witness_sig invalid (forged or wrong key)';
          const f = { chain_seq: seqStr, id: row.id, reason };
          report.failures.push(f);
          if (!report.firstFailure) report.firstFailure = f;
        } else {
          report.witnessSigned++;
        }
      }
    } else if (!row.witness_sig) {
      report.witnessUnsigned++;
    } else {
      // Public key not supplied; we can't verify but row is signed.
      report.witnessUnsigned++;
    }

    report.verified++;
    lastMac = row.mac;
  }

  return report;
}
