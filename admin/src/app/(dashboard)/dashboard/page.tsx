import Link from 'next/link';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import { getLocaleBundle } from '@/lib/ui-locale';
import { HOST_USABLE_WHERE } from '@/lib/host-filter';
import { UpdateFailureBanner } from '../components/UpdateFailureBanner';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const { s } = await getLocaleBundle();
  const [hostsTotal, hostsActive, domainsTotal, deployLogs, recentDeploys] =
    await Promise.all([
      prisma.hostVM.count(),
      prisma.hostVM.count({ where: HOST_USABLE_WHERE }),
      prisma.domain.count(),
      prisma.deployLog.count(),
      prisma.deployLog.findMany({
        orderBy: { created_at: 'desc' },
        take: 10,
        include: { host: { select: { label: true } } },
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
    </>
  );
}
