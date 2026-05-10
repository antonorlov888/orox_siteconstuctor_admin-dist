import { prisma } from '@/lib/db';
import { getLicenseStatus } from '@/lib/license';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import { getLocaleBundle } from '@/lib/ui-locale';
import RotateLicenseForm from './RotateLicenseForm';

export const dynamic = 'force-dynamic';

function fmtDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toISOString().slice(0, 10);
}

function daysUntil(d: Date): number {
  return Math.ceil((d.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

export default async function LicensePage() {
  const status = await getLicenseStatus();
  const uid = await requireUserId();
  const role = await getCurrentRole(uid);
  const isSuperadmin = role === 'superadmin';
  const [hostCount, userCount] = await Promise.all([
    prisma.hostVM.count(),
    prisma.user.count(),
  ]);
  const { s } = await getLocaleBundle();

  return (
    <div>
      <h1>{s.pages.systemLicense}</h1>

      {status.kind === 'missing' && (
        <div className="card" style={{ borderColor: 'var(--danger, #d33)', marginTop: 16 }}>
          <h2>{s.pages.licenseNotInstalledHeading}</h2>
          <p>{status.reason}</p>
          <p className="small dim">{s.pages.licenseNotInstalledHint}</p>
        </div>
      )}

      {status.kind === 'invalid' && (
        <div className="card" style={{ borderColor: 'var(--danger, #d33)', marginTop: 16 }}>
          <h2>{s.pages.licenseInvalidHeading}</h2>
          <p>{status.reason}</p>
        </div>
      )}

      {(status.kind === 'active' || status.kind === 'grace' || status.kind === 'expired') && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>{status.entitlements.customer_name}</h2>
          <p className="small dim">{s.pages.licenseLicenseIdLabel} <code>{status.entitlements.license_id}</code></p>

          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px', marginTop: 12 }}>
            <dt>{s.pages.dashboardColStatus}</dt>
            <dd>
              {status.kind === 'active' && (
                <span style={{ color: 'var(--ok, #070)' }}>
                  {s.pages.licenseStatusActiveTpl.replace('{days}', String(daysUntil(status.entitlements.expires_at)))}
                </span>
              )}
              {status.kind === 'grace' && (
                <span style={{ color: 'var(--warn, #c80)' }}>
                  {s.pages.licenseStatusGraceTpl.replace('{date}', fmtDate(status.grace_ends_at))}
                </span>
              )}
              {status.kind === 'expired' && (
                <span style={{ color: 'var(--danger, #d33)' }}>
                  {s.pages.licenseStatusExpired}
                </span>
              )}
            </dd>

            <dt>{s.pages.licenseDtIssued}</dt><dd>{fmtDate(status.entitlements.issued_at)}</dd>
            <dt>{s.pages.licenseDtExpires}</dt><dd>{fmtDate(status.entitlements.expires_at)}</dd>
            <dt>{s.pages.licenseDtSupport}</dt>
            <dd>{status.entitlements.support_tier}</dd>
            <dt>{s.pages.licenseDtHosts}</dt>
            <dd>
              {hostCount} / {status.entitlements.max_hosts}
              {hostCount >= status.entitlements.max_hosts && (
                <span style={{ color: 'var(--warn, #c80)', marginLeft: 8 }}>{s.pages.licenseAtCap}</span>
              )}
            </dd>
            <dt>{s.pages.licenseDtAdminUsers}</dt>
            <dd>
              {userCount} / {status.entitlements.max_admin_users}
            </dd>
            <dt>{s.pages.licenseDtFeatures}</dt>
            <dd>
              {status.entitlements.features.length === 0
                ? <span className="small dim">{s.pages.licenseFeaturesNone}</span>
                : status.entitlements.features.map((f) => (
                    <code key={f} style={{ marginRight: 8 }}>{f}</code>
                  ))}
            </dd>
          </dl>
        </div>
      )}

      {isSuperadmin && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>{s.pages.licenseRotateHeading}</h2>
          <p className="small dim" style={{ marginTop: 0 }}>{s.pages.licenseRotateDescription}</p>
          <RotateLicenseForm strings={s.pages} />
        </div>
      )}
    </div>
  );
}
