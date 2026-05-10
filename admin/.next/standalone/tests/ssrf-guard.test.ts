/**
 * v0.0.34 — SSRF guard contract.
 */
import { describe, it, expect } from 'vitest';
import {
  assertNotSsrf,
  SsrfRejection,
  _isPrivateV4ForTest,
  _isPrivateV6ForTest,
} from '../src/lib/ssrf-guard';

describe('ssrf-guard private IP detection', () => {
  it('flags RFC1918 v4', () => {
    expect(_isPrivateV4ForTest('10.0.0.1')).toBe(true);
    expect(_isPrivateV4ForTest('172.16.5.5')).toBe(true);
    expect(_isPrivateV4ForTest('192.168.1.1')).toBe(true);
  });
  it('flags AWS metadata + loopback', () => {
    expect(_isPrivateV4ForTest('169.254.169.254')).toBe(true);
    expect(_isPrivateV4ForTest('127.0.0.1')).toBe(true);
    expect(_isPrivateV4ForTest('0.0.0.0')).toBe(true);
  });
  it('passes through public v4', () => {
    expect(_isPrivateV4ForTest('1.1.1.1')).toBe(false);
    expect(_isPrivateV4ForTest('8.8.8.8')).toBe(false);
    expect(_isPrivateV4ForTest('203.0.113.5')).toBe(false);
  });
  it('flags v6 loopback + ULA + link-local', () => {
    expect(_isPrivateV6ForTest('::1')).toBe(true);
    expect(_isPrivateV6ForTest('fc00::1')).toBe(true);
    expect(_isPrivateV6ForTest('fd00::1')).toBe(true);
    expect(_isPrivateV6ForTest('fe80::1')).toBe(true);
  });
  it('flags IPv4-mapped private v6', () => {
    expect(_isPrivateV6ForTest('::ffff:10.0.0.1')).toBe(true);
    expect(_isPrivateV6ForTest('::ffff:1.1.1.1')).toBe(false);
  });
});

describe('ssrf-guard assertNotSsrf', () => {
  it('rejects bare RFC1918 v4 URL', async () => {
    await expect(assertNotSsrf('http://10.0.0.1/x')).rejects.toThrow(SsrfRejection);
  });
  it('rejects AWS metadata IMDSv1', async () => {
    await expect(
      assertNotSsrf('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toThrow(SsrfRejection);
  });
  it('rejects file: scheme', async () => {
    await expect(assertNotSsrf('file:///etc/passwd')).rejects.toThrow(SsrfRejection);
  });
  it('rejects loopback v6', async () => {
    await expect(assertNotSsrf('http://[::1]/x')).rejects.toThrow(SsrfRejection);
  });
  it('allows public IP', async () => {
    await expect(assertNotSsrf('https://1.1.1.1/x')).resolves.toBeUndefined();
  });
  it('allows opt-in loopback', async () => {
    await expect(
      assertNotSsrf('http://127.0.0.1:3001/x', { allowLoopback: true }),
    ).resolves.toBeUndefined();
  });
});
