import { prisma } from '@/lib/db';
import { getLicenseStatus } from '@/lib/license';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import { getLocaleBundle } from '@/lib/ui-locale';
import RotateLicenseForm from './RotateLicenseForm';
import type { UIStrings } from '@/lib/ui-locale';

export const dynamic = 'force-dynamic';

/**
 * v0.0.130 — map the small set of known license feature flags to a friendly
 * label per locale. Unknown flags fall through to the raw key so a future
 * server-side feature flip lights up immediately.
 */
function featureLabel(key: string, p: UIStrings['pages']): string {
  switch (key) {
    case 'rbac': return p.licenseFeatureRbac;
    case 'audit-export': return p.licenseFeatureAuditExport;
    case 'custom-branding': return p.licenseFeatureCustomBranding;
    case 'sso-saml': return p.licenseFeatureSsoSaml;
    case 'air-gap-install': return p.licenseFeatureAirgapInstall;
    default: return key;
  }
}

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
                    <span key={f} style={{ marginRight: 12, display: 'inline-block' }}>
                      <span>{featureLabel(f, s.pages)}</span>{' '}
                      <code className="small dim" title={f}>{f}</code>
                    </span>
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
