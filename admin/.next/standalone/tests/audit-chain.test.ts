/**
 * v0.0.31 — audit chain canonical JSON + HMAC determinism.
 *
 * Without this test, an innocent reordering of object keys at a call site
 * would silently break chain verification — Postgres JSONB strips key
 * order, but our HMAC was over the original JSON.stringify in v0.0.30.
 * The v0.0.31 canonical JSON normalizes both ends.
 */
import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { _canonicalJsonForTest as canonicalJson } from '../src/lib/audit';

describe('canonical JSON', () => {
  it('sorts object keys lexicographically', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it('is recursive (nested objects sorted too)', () => {
    expect(canonicalJson({ outer: { z: 1, a: 2 } })).toBe('{"outer":{"a":2,"z":1}}');
  });

  it('preserves array order', () => {
    expect(canonicalJson({ arr: [3, 1, 2] })).toBe('{"arr":[3,1,2]}');
  });

  it('handles null + primitives', () => {
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson('hello')).toBe('"hello"');
    expect(canonicalJson(42)).toBe('42');
    expect(canonicalJson(true)).toBe('true');
  });

  it('produces identical output for objects with reordered keys', () => {
    const a = { ip: '1.2.3.4', action: 'login', meta_json: { tag: 'v1', source: 'x' } };
    const b = { meta_json: { source: 'x', tag: 'v1' }, action: 'login', ip: '1.2.3.4' };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it('escapes special chars via JSON.stringify rules', () => {
    expect(canonicalJson({ k: 'a"b\\c' })).toBe('{"k":"a\\"b\\\\c"}');
  });
});

describe('HMAC chain determinism', () => {
  // Mirrors chainMac() in audit.ts — duplicated here to lock the contract.
  function chainMac(secret: string, prev: string, line: string): string {
    return createHmac('sha256', secret).update(prev).update('|').update(line).digest('hex');
  }

  it('same inputs produce same MAC across two writers', () => {
    const secret = 'a'.repeat(64);
    const line1 = canonicalJson({ b: 1, a: 2 });
    const line2 = canonicalJson({ a: 2, b: 1 });
    expect(line1).toBe(line2);
    expect(chainMac(secret, '', line1)).toBe(chainMac(secret, '', line2));
  });

  it('chain breaks on any mutation', () => {
    const secret = 'a'.repeat(64);
    const line = canonicalJson({ a: 1 });
    const mac = chainMac(secret, '', line);
    const tampered = canonicalJson({ a: 2 });
    expect(chainMac(secret, '', tampered)).not.toBe(mac);
  });

  it('chain breaks on prev_mac swap (DELETE detection)', () => {
    const secret = 'a'.repeat(64);
    const line = canonicalJson({ a: 1, chain_seq: '5' });
    const realPrev = 'aa'.repeat(32);
    const wrongPrev = 'bb'.repeat(32);
    expect(chainMac(secret, realPrev, line)).not.toBe(chainMac(secret, wrongPrev, line));
  });
});
