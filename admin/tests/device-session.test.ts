/**
 * v0.0.37 — device-session UA hash + IP class semantics.
 */
import { describe, it, expect } from 'vitest';
import { ipClass, _uaHashForTest } from '../src/lib/device-session';

describe('ipClass', () => {
  it('classifies RFC1918', () => {
    expect(ipClass('10.0.0.1')).toBe('v4:rfc1918:10');
    expect(ipClass('172.16.5.5')).toBe('v4:rfc1918:172');
    expect(ipClass('192.168.1.1')).toBe('v4:rfc1918:192');
  });
  it('classifies CGNAT', () => {
    expect(ipClass('100.64.5.5')).toBe('v4:cgnat');
  });
  it('classifies link-local + loopback', () => {
    expect(ipClass('169.254.169.254')).toBe('v4:link-local');
    expect(ipClass('127.0.0.1')).toBe('v4:loopback');
  });
  it('classifies public v4', () => {
    expect(ipClass('1.1.1.1')).toBe('v4:public');
    expect(ipClass('8.8.8.8')).toBe('v4:public');
  });
  it('classifies v6', () => {
    expect(ipClass('::1')).toBe('v6');
    expect(ipClass('2001:db8::1')).toBe('v6');
  });
  it('handles null + garbage', () => {
    expect(ipClass(null)).toBe('unknown');
    expect(ipClass('not-an-ip')).toBe('unknown');
  });
});

describe('uaHash', () => {
  it('produces deterministic 32-char output', () => {
    process.env.NEXTAUTH_SECRET = 'a'.repeat(64);
    const a = _uaHashForTest('Mozilla/5.0 (X11; Linux x86_64)');
    const b = _uaHashForTest('Mozilla/5.0 (X11; Linux x86_64)');
    expect(a).toBe(b);
    expect(a.length).toBe(32);
  });
  it('different UAs hash differently', () => {
    process.env.NEXTAUTH_SECRET = 'a'.repeat(64);
    expect(_uaHashForTest('A')).not.toBe(_uaHashForTest('B'));
  });
  it('changes with secret rotation', () => {
    process.env.NEXTAUTH_SECRET = 'a'.repeat(64);
    const a = _uaHashForTest('test-ua');
    process.env.NEXTAUTH_SECRET = 'b'.repeat(64);
    const b = _uaHashForTest('test-ua');
    expect(a).not.toBe(b);
  });
});
