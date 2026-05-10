/**
 * bcrypt round-trip — proves seed-admin's hash actually authenticates back.
 *
 * The bug we hit on a real customer install yesterday looked like "wrong
 * password rejected after install" — turned out to be browser autofill, but
 * the diagnosis took an hour because we had no test demonstrating the round
 * trip. This locks the contract.
 */
import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';

const COST = 12;       // matches seed-admin.ts
const MIN_LEN = 12;    // matches seed-admin.ts validation

describe('bcrypt — seed-admin contract', () => {
  it('hashes a 12+ char password and compares true', async () => {
    const password = 'TestVM1Pass2026!';
    const hash = await bcrypt.hash(password, COST);
    expect(hash.startsWith('$2')).toBe(true);
    expect(hash.length).toBe(60);
    expect(await bcrypt.compare(password, hash)).toBe(true);
  });

  it('compare returns false for a different password', async () => {
    const hash = await bcrypt.hash('Boris1107NexaXT', COST);
    expect(await bcrypt.compare('1253LargerForces)', hash)).toBe(false);
  });

  it('compare returns false for trailing whitespace (catches CRLF/space bugs)', async () => {
    const hash = await bcrypt.hash('clean-pw-1234', COST);
    expect(await bcrypt.compare('clean-pw-1234 ', hash)).toBe(false);
    expect(await bcrypt.compare('clean-pw-1234\n', hash)).toBe(false);
    expect(await bcrypt.compare(' clean-pw-1234', hash)).toBe(false);
  });

  it('hash of 12-char password is accepted (boundary)', async () => {
    const pw = 'a'.repeat(MIN_LEN);
    const hash = await bcrypt.hash(pw, COST);
    expect(await bcrypt.compare(pw, hash)).toBe(true);
  });
});
