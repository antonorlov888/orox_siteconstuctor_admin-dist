import Link from 'next/link';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import { getLocaleBundle } from '@/lib/ui-locale';
import type { UIStrings } from '@/lib/ui-locale';

export const dynamic = 'force-dynamic';

function statusTone(s: string): 'ok' | 'err' | 'pending' | 'default' {
  if (s === 'active') return 'ok';
  if (s === 'error') return 'err';
  if (s === 'pending' || s === 'provisioning') return 'pending';
  return 'default';
}

function statusLabel(raw: string, p: UIStrings['pages']): string {
  switch (raw) {
    case 'pending': return p.hostsStatusPending;
    case 'active': return p.hostsStatusActive;
    case 'error': return p.hostsStatusError;
    case 'provisioning': return p.hostsStatusProvisioning;
    default: return raw;
  }
}

function bootstrapStateLabel(raw: string, p: UIStrings['pages']): string {
  if (raw === 'pending') return p.hostsBootstrapStatePending;
  if (raw === 'ok') return p.hostsBootstrapStateOk;
  return raw;
}

export default async function HostsListPage() {
  const { s } = await getLocaleBundle();
  const hosts = await prisma.hostVM.findMany({
    orderBy: { created_at: 'desc' },
    select: {
      id: true,
      label: true,
      ip: true,
      status: true,
      bootstrap_state: true,
      renderer_version: true,
      supported_schema_versions: true,
      created_at: true,
    },
  });

  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>{s.pages.hostsList}</h1>
        <div className="spacer" />
        <Link className="btn" href="/hosts/new">{s.pages.hostsAdd}</Link>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        {hosts.length === 0 ? (
          <p className="dim">
            {s.pages.hostsEmpty}{' '}
            <Link href="/hosts/new">{s.pages.hostsEmptyAddOne}</Link>.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{s.pages.hostsColLabel}</th>
                <th>{s.pages.hostsColIp}</th>
                <th>{s.pages.hostsColStatus}</th>
                <th>{s.pages.hostsColBootstrap}</th>
                <th>{s.pages.hostsColRenderer}</th>
                <th>{s.pages.hostsColSchemas}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {hosts.map((h) => (
                <tr key={h.id}>
                  <td><Link href={`/hosts/${h.id}`}>{h.label}</Link></td>
                  <td className="mono">{h.ip}</td>
                  <td><Badge tone={statusTone(h.status)}>{statusLabel(h.status, s.pages)}</Badge></td>
                  <td><Badge tone={h.bootstrap_state === 'ok' ? 'ok' : h.bootstrap_state.startsWith('failed') ? 'err' : 'pending'}>{bootstrapStateLabel(h.bootstrap_state, s.pages)}</Badge></td>
                  <td className="mono small">{h.renderer_version ?? '—'}</td>
                  <td className="mono small">{h.supported_schema_versions.join(',') || '—'}</td>
                  <td><Link className="btn small secondary" href={`/hosts/${h.id}`}>{s.pages.hostsColView}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
