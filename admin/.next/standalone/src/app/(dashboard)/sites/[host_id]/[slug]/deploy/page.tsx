import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import { getLocaleBundle } from '@/lib/ui-locale';

export const dynamic = 'force-dynamic';

export default async function DeployLogPage({
  params,
}: {
  params: Promise<{ host_id: string; slug: string }>;
}) {
  const { host_id, slug } = await params;
  const host = await prisma.hostVM.findUnique({ where: { id: host_id } });
  if (!host) notFound();
  const { s } = await getLocaleBundle();

  const logs = await prisma.deployLog.findMany({
    where: { host_id, slug },
    orderBy: { created_at: 'desc' },
    take: 50,
  });

  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>
          {(() => {
            const parts = s.pages.deployLogTitleTpl
              .replace('{host}', host.label)
              .split('{slug}');
            return parts.flatMap((part, i) =>
              i < parts.length - 1
                ? [part, <span key={`s-${i}`} className="mono">{slug}</span>]
                : [part],
            );
          })()}
        </h1>
        <div className="spacer" />
        <Link className="btn secondary" href={`/sites/${host_id}/${encodeURIComponent(slug)}`}>
          {s.pages.deployLogBackToEditor}
        </Link>
      </div>
      <div className="card">
        {logs.length === 0 ? (
          <p className="dim">{s.pages.deployLogEmpty}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{s.pages.deployLogColWhen}</th>
                <th>{s.pages.deployLogColStatus}</th>
                <th>{s.pages.deployLogColSchema}</th>
                <th>{s.pages.deployLogColMessage}</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="mono small">{l.created_at.toISOString()}</td>
                  <td>
                    <Badge tone={l.status === 'success' ? 'ok' : 'err'}>
                      {l.status === 'success'
                        ? s.pages.deployLogStatusSuccess
                        : l.status === 'failed'
                        ? s.pages.deployLogStatusFailed
                        : l.status}
                    </Badge>
                  </td>
                  <td className="mono">v{l.schema_version}</td>
                  <td className="small dim" style={{ maxWidth: 500, whiteSpace: 'pre-wrap' }}>
                    {l.message}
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
