import Link from 'next/link';
import { prisma } from '@/lib/db';

/**
 * v0.0.75 — Phase 1.3 cert expiry banner.
 *
 * Server component rendered once per dashboard pageview. Queries hosts
 * whose soonest cert expires within 14 days and surfaces a yellow banner
 * (red < 7 days). Pulls from HostVM.cert_expires_at, which is populated
 * by the capabilities response on every deploy. A host with no cert
 * telemetry yet (pre-v0.0.75 hosts) is silently ignored.
 */

const WARN_THRESHOLD_DAYS = 14;
const CRITICAL_THRESHOLD_DAYS = 7;

export default async function CertExpiryBanner() {
  const now = new Date();
  const cutoff = new Date(now.getTime() + WARN_THRESHOLD_DAYS * 86_400_000);

  const hosts = await prisma.hostVM.findMany({
    where: {
      cert_expires_at: { not: null, lt: cutoff },
    },
    select: {
      id: true,
      label: true,
      cert_expires_at: true,
      cert_min_days_remaining: true,
    },
    orderBy: { cert_expires_at: 'asc' },
  });

  if (hosts.length === 0) return null;

  const minDays = Math.min(
    ...hosts.map((h) => {
      if (h.cert_min_days_remaining != null) return h.cert_min_days_remaining;
      if (!h.cert_expires_at) return Infinity;
      return Math.ceil((h.cert_expires_at.getTime() - now.getTime()) / 86_400_000);
    }),
  );
  const critical = minDays <= CRITICAL_THRESHOLD_DAYS;

  const bg = critical ? '#fee' : '#fff7e0';
  const fg = critical ? '#900' : '#7a5200';
  const border = critical ? '#fbb' : '#f0d28a';

  // Cap the inline list at 3 hosts; "+ N more" falls through to the hosts page.
  const visible = hosts.slice(0, 3);
  const more = hosts.length - visible.length;

  return (
    <div
      style={{ padding: '10px 16px', background: bg, color: fg, borderBottom: `1px solid ${border}` }}
      role="alert"
    >
      <b>
        {critical
          ? `TLS cert expires in ${minDays} day(s)`
          : `TLS cert expires in ${minDays} day(s) — Let's Encrypt renewal may be stuck`}
        {' '}—{' '}
      </b>
      {visible.map((h, i) => (
        <span key={h.id}>
          <Link href={`/hosts/${h.id}`} style={{ color: fg, textDecoration: 'underline' }}>
            {h.label}
          </Link>
          {h.cert_min_days_remaining != null ? ` (${h.cert_min_days_remaining}d)` : ''}
          {i < visible.length - 1 ? ', ' : ''}
        </span>
      ))}
      {more > 0 && <span> + {more} more</span>}
    </div>
  );
}
