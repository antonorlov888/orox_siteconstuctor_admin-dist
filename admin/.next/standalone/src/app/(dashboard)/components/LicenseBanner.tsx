import Link from 'next/link';
import { getLicenseStatus } from '@/lib/license';

/**
 * Server component rendered once per dashboard pageview. Shows a banner
 * whenever the license is missing, invalid, within 30 days of expiry, or
 * past expiry. No banner at all for healthy licenses with >30 days left.
 */
export default async function LicenseBanner() {
  const status = await getLicenseStatus();
  const now = Date.now();

  if (status.kind === 'missing') {
    return (
      <div style={{ padding: '10px 16px', background: '#fee', color: '#900', borderBottom: '1px solid #fbb' }}>
        <b>License required.</b> This installation is not associated with a valid commercial license.{' '}
        <Link href="/system/license" style={{ color: '#900', textDecoration: 'underline' }}>Details →</Link>
      </div>
    );
  }
  if (status.kind === 'invalid') {
    return (
      <div style={{ padding: '10px 16px', background: '#fee', color: '#900', borderBottom: '1px solid #fbb' }}>
        <b>License invalid.</b> {status.reason}{' '}
        <Link href="/system/license" style={{ color: '#900', textDecoration: 'underline' }}>Details →</Link>
      </div>
    );
  }
  if (status.kind === 'expired') {
    return (
      <div style={{ padding: '10px 16px', background: '#fee', color: '#900', borderBottom: '1px solid #fbb' }}>
        <b>License expired past grace.</b> Admin UI is read-only until renewed. Host VMs keep serving visitors.{' '}
        <Link href="/system/license" style={{ color: '#900', textDecoration: 'underline' }}>Details →</Link>
      </div>
    );
  }
  if (status.kind === 'grace') {
    const daysLeft = Math.ceil((status.grace_ends_at.getTime() - now) / 86400000);
    return (
      <div style={{ padding: '10px 16px', background: '#fff7e0', color: '#7a5200', borderBottom: '1px solid #f0d28a' }}>
        <b>License expired — in grace period.</b> {daysLeft} day(s) left before admin UI goes read-only.{' '}
        <Link href="/system/license" style={{ color: '#7a5200', textDecoration: 'underline' }}>Renew →</Link>
      </div>
    );
  }

  // active: warn if within 30 days
  const daysLeft = Math.ceil((status.entitlements.expires_at.getTime() - now) / 86400000);
  if (daysLeft <= 30) {
    return (
      <div style={{ padding: '10px 16px', background: '#fff7e0', color: '#7a5200', borderBottom: '1px solid #f0d28a' }}>
        <b>License renewal due in {daysLeft} day(s).</b>{' '}
        <Link href="/system/license" style={{ color: '#7a5200', textDecoration: 'underline' }}>Details →</Link>
      </div>
    );
  }
  return null;
}
