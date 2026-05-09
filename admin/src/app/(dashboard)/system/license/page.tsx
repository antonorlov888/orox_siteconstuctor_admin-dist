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
          <h2>License not installed</h2>
          <p>{status.reason}</p>
          <p className="small dim">
            Set <code>FF_LICENSE_KEY</code> in <code>/opt/ff-admin/admin/.env</code> or place the JWT
            at <code>/etc/ff-admin/license.key</code> (owner root, mode 0400), then restart the
            <code> ff-admin </code> systemd unit.
          </p>
        </div>
      )}

      {status.kind === 'invalid' && (
        <div className="card" style={{ borderColor: 'var(--danger, #d33)', marginTop: 16 }}>
          <h2>License invalid</h2>
          <p>{status.reason}</p>
        </div>
      )}

      {(status.kind === 'active' || status.kind === 'grace' || status.kind === 'expired') && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>{status.entitlements.customer_name}</h2>
          <p className="small dim">License ID: <code>{status.entitlements.license_id}</code></p>

          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px', marginTop: 12 }}>
            <dt>Status</dt>
            <dd>
              {status.kind === 'active' && (
                <span style={{ color: 'var(--ok, #070)' }}>
                  Active · {daysUntil(status.entitlements.expires_at)} day(s) remaining
                </span>
              )}
              {status.kind === 'grace' && (
                <span style={{ color: 'var(--warn, #c80)' }}>
                  Expired — in 14-day grace period (writes blocked for new resources, deploys still allowed).
                  Grace ends <b>{fmtDate(status.grace_ends_at)}</b>.
                </span>
              )}
              {status.kind === 'expired' && (
                <span style={{ color: 'var(--danger, #d33)' }}>
                  Expired past grace. Admin UI is read-only. Host VMs continue to serve visitors.
                </span>
              )}
            </dd>

            <dt>Issued</dt><dd>{fmtDate(status.entitlements.issued_at)}</dd>
            <dt>Expires</dt><dd>{fmtDate(status.entitlements.expires_at)}</dd>
            <dt>Support tier</dt><dd>{status.entitlements.support_tier}</dd>
            <dt>Hosts</dt>
            <dd>
              {hostCount} / {status.entitlements.max_hosts}
              {hostCount >= status.entitlements.max_hosts && (
                <span style={{ color: 'var(--warn, #c80)', marginLeft: 8 }}>at cap</span>
              )}
            </dd>
            <dt>Admin users</dt>
            <dd>
              {userCount} / {status.entitlements.max_admin_users}
            </dd>
            <dt>Features</dt>
            <dd>
              {status.entitlements.features.length === 0
                ? <span className="small dim">none</span>
                : status.entitlements.features.map((f) => (
                    <code key={f} style={{ marginRight: 8 }}>{f}</code>
                  ))}
            </dd>
          </dl>
        </div>
      )}

      {isSuperadmin && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Rotate license</h2>
          <p className="small dim" style={{ marginTop: 0 }}>
            Paste a renewal JWT issued by your licensor. Admin verifies the
            signature, refuses customer mismatches, then atomic-writes the
            new key to <code>/etc/ff-admin/license.key</code> and clears the
            in-process cache. No service restart required.
          </p>
          <RotateLicenseForm />
        </div>
      )}
    </div>
  );
}
