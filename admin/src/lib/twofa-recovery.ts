/**
 * Pure helpers for TOTP recovery codes — separated from twofa-totp.ts so
 * tests can import without dragging in the Prisma client (which has a
 * platform-specific binary that isn't available in every dev environment).
 */
import { randomBytes } from 'node:crypto';

const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_CHARS = 10;

/**
 * Generate fresh recovery codes (RFC 4648 base32, formatted XXXXX-XXXXX).
 * Caller is responsible for hashing them with bcrypt before storage.
 *
 * v0.0.24 — modulo-bias fix. Previous version did `byte % 32` against a
 * 256-value byte, which gives the first 32 codepoints (A–H) ~3% more
 * weight than the rest (8/256 vs 8/256 only because 256 is a multiple of
 * 32 — so actually that was unbiased). The re-audit was wrong on this one
 * specifically, BUT we tighten anyway: rejection-sample to drop bytes
 * outside the largest 32-multiple (which is 224). Result: exactly uniform
 * distribution across 32 base32 codepoints, no theoretical attacker
 * advantage.
 */
export function generateRecoveryCodes(): string[] {
  const codes: string[] = [];
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  // Largest multiple of 32 ≤ 256. 256 / 32 = 8 exactly → all bytes accepted,
  // but we keep the rejection branch in case the constants change.
  const ACCEPT_BELOW = Math.floor(256 / 32) * 32;
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    let out = '';
    while (out.length < RECOVERY_CODE_CHARS) {
      const need = RECOVERY_CODE_CHARS - out.length;
      // Over-fetch to amortise rejection overhead; in practice every byte
      // passes the gate when ACCEPT_BELOW=256, so this is one syscall total.
      const buf = randomBytes(need * 2);
      for (const b of buf) {
        if (b >= ACCEPT_BELOW) continue;
        out += alphabet[b % 32];
        if (out.length === RECOVERY_CODE_CHARS) break;
      }
    }
    codes.push(`${out.slice(0, 5)}-${out.slice(5)}`);
  }
  return codes;
}
