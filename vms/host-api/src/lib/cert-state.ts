import * as fs from 'node:fs';

/**
 * v0.0.75 — read the cert-expiry state written by /usr/local/sbin/ff-cert-check.
 *
 * The shell script runs daily, parses `certbot certificates --quiet`, and
 * drops a JSON blob like:
 *
 *   {
 *     "checked_at": "2026-05-07T12:00:00Z",
 *     "certbot_present": true,
 *     "soonest_expires_at": "2026-08-01T12:34:56Z",
 *     "min_days_remaining": 86,
 *     "domains": [{ "name": "...", "domains": "...", "expires_at": "...", "days_remaining": 86 }]
 *   }
 *
 * host-api never writes this file. It only forwards the relevant scalars to
 * admin via /capabilities. Missing file = certbot not installed yet, or the
 * timer hasn't fired since boot — return null and let admin treat that as
 * "no signal" (banner stays hidden).
 */

export interface CertExpiryDomain {
  name: string;
  domains: string;
  expires_at: string;
  days_remaining: number | null;
}

export interface CertExpirySnapshot {
  checked_at: string;
  certbot_present: boolean;
  soonest_expires_at: string | null;
  min_days_remaining: number | null;
  domains: CertExpiryDomain[];
}

const STATE_PATH = '/var/lib/ff-host/cert_expiry.json';

export function readCertExpiry(path = STATE_PATH): CertExpirySnapshot | null {
  let raw: string;
  try {
    raw = fs.readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    return null;
  }
  return parseCertExpiryJson(raw);
}

export function parseCertExpiryJson(raw: string): CertExpirySnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const o = parsed as Record<string, unknown>;
  const checked_at = typeof o.checked_at === 'string' ? o.checked_at : '';
  if (!checked_at) return null;
  const soonest = o.soonest_expires_at;
  const minDays = o.min_days_remaining;
  const domains = Array.isArray(o.domains)
    ? (o.domains as unknown[]).map((d): CertExpiryDomain | null => {
        if (!d || typeof d !== 'object') return null;
        const e = d as Record<string, unknown>;
        if (typeof e.name !== 'string' || typeof e.expires_at !== 'string') return null;
        return {
          name: e.name,
          domains: typeof e.domains === 'string' ? e.domains : '',
          expires_at: e.expires_at,
          days_remaining: typeof e.days_remaining === 'number' ? e.days_remaining : null,
        };
      }).filter((d): d is CertExpiryDomain => d != null)
    : [];

  return {
    checked_at,
    certbot_present: o.certbot_present !== false,
    soonest_expires_at: typeof soonest === 'string' ? soonest : null,
    min_days_remaining: typeof minDays === 'number' ? minDays : null,
    domains,
  };
}
