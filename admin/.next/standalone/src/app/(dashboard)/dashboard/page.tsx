import Link from 'next/link';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import { getLocaleBundle } from '@/lib/ui-locale';
import { HOST_USABLE_WHERE } from '@/lib/host-filter';
import { UpdateFailureBanner } from '../components/UpdateFailureBanner';
import HostVitalsGrid from './HostVitalsGrid';

export const dynamic = 'force-dynamic';

// v0.0.119 — operator-facing audit actions surfaced on the dashboard.
// We deliberately exclude the 2FA / TOTP / pwreset noise; those have
// their own /audit page filter. The list keeps the dashboard feed
// focused on "what changed in the system" — deploys, host changes,
// license rotation, logins, auto-update lifecycle.
const DASHBOARD_AUDIT_ACTIONS = [
  'login', 'logout',
  'host.add', 'host.remove', 'host.resume_bootstrap', 'host.rotate_credentials',
  'site.create', 'site.deploy', 'site.deleted', 'site.purged_from_host',
  'site.upload_document', 'site.upload_asset',
  'domain.attach', 'domain.detach', 'admin_domain.attach',
  'license.rotate',
  'update.started', 'update.succeeded', 'update.failed',
  'system.update_triggered',
  'user.add', 'user.remove',
  'rbac.grant', 'rbac.revoke',
  'backup.run',
] as const;

export default async function DashboardPage() {
  const { s } = await getLocaleBundle();
  const [
    hostsTotal,
    hostsActive,
    domainsTotal,
    deployLogs,
    recentDeploys,
    activeHosts,
    recentActivity,
  ] = await Promise.all([
    prisma.hostVM.count(),
    prisma.hostVM.count({ where: HOST_USABLE_WHERE }),
    prisma.domain.count(),
    prisma.deployLog.count(),
    prisma.deployLog.findMany({
      orderBy: { created_at: 'desc' },
      take: 10,
      include: { host: { select: { label: true } } },
    }),
    prisma.hostVM.findMany({
      where: HOST_USABLE_WHERE,
      select: { id: true, label: true, ip: true },
      orderBy: { created_at: 'asc' },
    }),
    prisma.auditEvent.findMany({
      where: { action: { in: [...DASHBOARD_AUDIT_ACTIONS] } },
      orderBy: { created_at: 'desc' },
      take: 20,
      include: { actor: { select: { email: true } } },
    }),
  ]);

  return (
    <>
      <h1>{s.pages.dashboard}</h1>
      {/* Stage 1 auto-update: surface any failed update runs from the last 24h. */}
      <UpdateFailureBanner />
      <div className="row" style={{ gap: 16 }}>
        <div className="card" style={{ flex: 1, minWidth: 200 }}>
          <p className="dim small">{s.pages.dashboardCardHosts}</p>
          <p style={{ fontSize: 28, margin: 0 }}>{hostsActive} / {hostsTotal}</p>
          <p className="dim small">{s.pages.dashboardActiveTotal}</p>
        </div>
        <div className="card" style={{ flex: 1, minWidth: 200 }}>
          <p className="dim small">{s.pages.dashboardCardDomains}</p>
          <p style={{ fontSize: 28, margin: 0 }}>{domainsTotal}</p>
        </div>
        <div className="card" style={{ flex: 1, minWidth: 200 }}>
          <p className="dim small">{s.pages.dashboardCardDeploys} ({s.pages.dashboardCardDeploysAllTime})</p>
          <p style={{ fontSize: 28, margin: 0 }}>{deployLogs}</p>
        </div>
      </div>

      {/* v0.0.119 — per-host vitals (disk / RAM / load / uptime). */}
      <HostVitalsGrid hosts={activeHosts} strings={s.pages} />

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>{s.pages.dashboardRecentDeploys}</h2>
          <div className="spacer" />
          <Link className="btn secondary small" href="/sites">{s.pages.dashboardAllSites}</Link>
        </div>
        {recentDeploys.length === 0 ? (
          <p className="dim small">{s.pages.hostDetailNoDeploys}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{s.pages.dashboardColWhen}</th>
                <th>{s.pages.dashboardColHost}</th>
                <th>{s.pages.dashboardColSlug}</th>
                <th>{s.pages.dashboardColStatus}</th>
                <th>{s.pages.dashboardColMessage}</th>
              </tr>
            </thead>
            <tbody>
              {recentDeploys.map((d) => (
                <tr key={d.id}>
                  <td className="mono small">{d.created_at.toISOString()}</td>
                  <td>{d.host.label}</td>
                  <td className="mono">{d.slug}</td>
                  <td>
                    <Badge tone={d.status === 'success' ? 'ok' : 'err'}>
                      {d.status}
                    </Badge>
                  </td>
                  <td className="small dim">{d.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* v0.0.119 — operator activity feed. Shows the last 20 audit
          events filtered to high-signal actions; full log lives at
          /audit. */}
      <div className="card">
        <div className="row" style={{ alignItems: 'baseline' }}>
          <h2 style={{ margin: 0 }}>{s.pages.dashboardActivity}</h2>
          <span className="dim small" style={{ marginLeft: 8 }}>{s.pages.dashboardActivityHint}</span>
          <div className="spacer" />
          <Link className="btn secondary small" href="/audit">/audit</Link>
        </div>
        {recentActivity.length === 0 ? (
          <p className="dim small">{s.pages.dashboardActivityNone}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{s.pages.dashboardColWhen}</th>
                <th>{s.pages.dashboardActivityColAction}</th>
                <th>{s.pages.dashboardActivityColActor}</th>
                <th>{s.pages.dashboardActivityColIp}</th>
                <th>{s.pages.dashboardActivityColTarget}</th>
              </tr>
            </thead>
            <tbody>
              {recentActivity.map((e) => (
                <tr key={e.id}>
                  <td className="mono small">{e.created_at.toISOString().slice(0, 19).replace('T', ' ')}</td>
                  <td className="mono small">{e.action}</td>
                  <td className="small">{e.actor?.email ?? '—'}</td>
                  <td className="mono small">{e.ip ?? '—'}</td>
                  <td className="mono small">
                    {e.target_type ? `${e.target_type}${e.target_id ? `:${e.target_id.slice(0, 16)}` : ''}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
