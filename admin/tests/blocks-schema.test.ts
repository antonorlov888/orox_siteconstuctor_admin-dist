/**
 * Schema invariants — proves the marketing-page claim about block count
 * matches the actual exported BLOCK_TYPES list. If this test fails because
 * someone added/removed a block type, update both the test count AND
 * weco.nexaxt.com index.html `cap_lead` text in the same commit.
 *
 * v0.0.79 — bumped to 19 (added `qa` block).
 * v0.0.82 — bumped to 20 (added `capital` block).
 */
import { describe, it, expect } from 'vitest';
import { BLOCK_TYPES, ADDABLE_BLOCK_TYPES } from '../src/components/BlockEditor';
import { SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS } from '@shared/blocks';

describe('block schema — marketing-claim invariants', () => {
  it('BLOCK_TYPES has 20 entries (matches "20 готовых блоков" on weco.nexaxt.com)', () => {
    expect(BLOCK_TYPES.length).toBe(20);
  });

  it('ADDABLE_BLOCK_TYPES is a subset of BLOCK_TYPES', () => {
    for (const t of ADDABLE_BLOCK_TYPES) {
      expect(BLOCK_TYPES).toContain(t);
    }
  });

  it('every block type appears at most once in BLOCK_TYPES', () => {
    const set = new Set(BLOCK_TYPES);
    expect(set.size).toBe(BLOCK_TYPES.length);
  });

  it('schema version matches CLAUDE.md invariant (SCHEMA_VERSION = 2)', () => {
    expect(SCHEMA_VERSION).toBe(2);
  });

  it('supported schema versions are [1, 2] (back-compat with v1 configs)', () => {
    expect([...SUPPORTED_SCHEMA_VERSIONS]).toEqual([1, 2]);
  });
});
