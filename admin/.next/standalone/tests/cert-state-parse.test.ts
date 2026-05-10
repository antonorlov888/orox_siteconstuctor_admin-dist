/**
 * v0.0.75 — host-api cert-state parser. The shell script produces a JSON
 * file; host-api reads it via parseCertExpiryJson. These tests pin the
 * behavior end-to-end so a malformed file (or an empty domain list) never
 * breaks /capabilities.
 */
import { describe, it, expect } from 'vitest';
import { parseCertExpiryJson } from '../../vms/host-api/src/lib/cert-state';

describe('parseCertExpiryJson', () => {
  it('parses a healthy snapshot with one cert', () => {
    const raw = JSON.stringify({
      checked_at: '2026-05-07T12:00:00Z',
      certbot_present: true,
      soonest_expires_at: '2026-08-01T12:34:56Z',
      min_days_remaining: 86,
      domains: [
        { name: 'site.example', domains: 'site.example www.site.example', expires_at: '2026-08-01T12:34:56Z', days_remaining: 86 },
      ],
    });
    const out = parseCertExpiryJson(raw);
    expect(out).not.toBeNull();
    expect(out!.soonest_expires_at).toBe('2026-08-01T12:34:56Z');
    expect(out!.min_days_remaining).toBe(86);
    expect(out!.domains).toHaveLength(1);
    expect(out!.domains[0].name).toBe('site.example');
  });

  it('returns null on garbage input', () => {
    expect(parseCertExpiryJson('not-json')).toBeNull();
    expect(parseCertExpiryJson('null')).toBeNull();
    expect(parseCertExpiryJson('true')).toBeNull();
  });

  it('handles empty-cert "no certs yet" snapshots', () => {
    const raw = JSON.stringify({
      checked_at: '2026-05-07T12:00:00Z',
      certbot_present: true,
      soonest_expires_at: null,
      min_days_remaining: null,
      domains: [],
    });
    const out = parseCertExpiryJson(raw);
    expect(out).not.toBeNull();
    expect(out!.soonest_expires_at).toBeNull();
    expect(out!.domains).toEqual([]);
  });

  it('reports certbot_present=false when the host has no certbot', () => {
    const raw = JSON.stringify({
      checked_at: '2026-05-07T12:00:00Z',
      certbot_present: false,
      soonest_expires_at: null,
      min_days_remaining: null,
      domains: [],
    });
    const out = parseCertExpiryJson(raw);
    expect(out!.certbot_present).toBe(false);
  });

  it('drops malformed domain entries silently', () => {
    const raw = JSON.stringify({
      checked_at: '2026-05-07T12:00:00Z',
      certbot_present: true,
      soonest_expires_at: '2026-08-01T12:34:56Z',
      min_days_remaining: 86,
      domains: [
        { name: 'good', domains: 'd', expires_at: '2026-08-01T12:34:56Z', days_remaining: 86 },
        { name: 'no-expires' /* missing expires_at */ },
        'not-an-object',
        null,
      ],
    });
    const out = parseCertExpiryJson(raw);
    expect(out!.domains).toHaveLength(1);
    expect(out!.domains[0].name).toBe('good');
  });
});
