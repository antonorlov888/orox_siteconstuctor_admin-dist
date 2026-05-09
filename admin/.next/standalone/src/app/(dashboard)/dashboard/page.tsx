import Link from 'next/link';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import { getLocaleBundle } from '@/lib/ui-locale';
import { UpdateFailureBanner } from '../components/UpdateFailureBanner';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const { s } = await getLocaleBundle();
  const [hostsTotal, hostsActive, domainsTotal, deployLogs, recentDeploys] =
    await Promise.all([
      prisma.hostVM.count(),
      prisma.hostVM.count({ where: { status: 'active' } }),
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
          <p className="dim small">Hosts</p>
          <p style={{ fontSize: 28, margin: 0 }}>{hostsActive} / {hostsTotal}</p>
          <p className="dim small">active / total</p>
        </div>
        <div className="card" style={{ flex: 1, minWidth: 200 }}>
          <p className="dim small">Domains</p>
          <p style={{ fontSize: 28, margin: 0 }}>{domainsTotal}</p>
        </div>
        <div className="card" style={{ flex: 1, minWidth: 200 }}>
          <p className="dim small">Deploys (all-time)</p>
          <p style={{ fontSize: 28, margin: 0 }}>{deployLogs}</p>
        </div>
      </div>

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Recent deploys</h2>
          <div className="spacer" />
          <Link className="btn secondary small" href="/sites">All sites</Link>
        </div>
        {recentDeploys.length === 0 ? (
          <p className="dim small">No deploys yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Host</th>
                <th>Slug</th>
                <th>Status</th>
                <th>Message</th>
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
