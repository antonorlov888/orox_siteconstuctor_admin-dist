import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import ResumeButton from './ResumeButton';
import DeleteButton from './DeleteButton';
import Fail2banPanel from './Fail2banPanel';
import HostStatsPanel from './HostStatsPanel';

export const dynamic = 'force-dynamic';

export default async function HostDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const host = await prisma.hostVM.findUnique({
    where: { id },
    include: {
      domains: true,
      deploy_logs: {
        orderBy: { created_at: 'desc' },
        take: 20,
      },
    },
  });
  if (!host) notFound();

  const log = (host.bootstrap_log_json as null | {
    steps?: { step: string; status: string; details?: string }[];
    error?: string;
  }) ?? null;

  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>{host.label}</h1>
        <Badge tone={host.status === 'active' ? 'ok' : host.status === 'error' ? 'err' : 'pending'}>
          {host.status}
        </Badge>
        <div className="spacer" />
        <ResumeButton hostId={host.id} />
        <DeleteButton hostId={host.id} />
      </div>

      <div className="card">
        <h2>Details</h2>
        <table>
          <tbody>
            <tr><th>IP</th><td className="mono">{host.ip}</td></tr>
            <tr><th>SSH port</th><td className="mono">{host.ssh_port}</td></tr>
            <tr><th>Bootstrap</th><td><Badge tone={host.bootstrap_state === 'ok' ? 'ok' : host.bootstrap_state.startsWith('failed') ? 'err' : 'pending'}>{host.bootstrap_state}</Badge></td></tr>
            <tr><th>Renderer version</th><td className="mono">{host.renderer_version ?? '—'}</td></tr>
            <tr><th>Supported schemas</th><td className="mono">{host.supported_schema_versions.join(',') || '—'}</td></tr>
            <tr><th>Created</th><td className="mono small">{host.created_at.toISOString()}</td></tr>
            <tr><th>Credentials</th><td className="dim small">encrypted at rest (AES-256-GCM, key v{host.key_version})</td></tr>
            {/* F-01: show the captured ed25519 host-key fingerprint. Once set,
                subsequent SSH connects fail closed on mismatch. */}
            <tr><th>SSH host key</th><td className="mono small">{host.host_key_fingerprint ?? <span className="dim">— (not yet captured)</span>}</td></tr>
            <tr><th>Pinned commit</th><td className="mono small">{host.expected_commit ?? <span className="dim">— (not yet set)</span>}</td></tr>
          </tbody>
        </table>
      </div>

      {log && (
        <div className="card">
          <h2>Bootstrap steps</h2>
          {log.error && <p className="error small">{log.error}</p>}
          {log.steps && log.steps.length > 0 ? (
            <table>
              <thead><tr><th>Step</th><th>Status</th><th>Details</th></tr></thead>
              <tbody>
                {log.steps.map((s, i) => (
                  <tr key={i}>
                    <td className="mono">{s.step}</td>
                    <td><Badge tone={s.status === 'ok' ? 'ok' : s.status === 'failed' ? 'err' : 'pending'}>{s.status}</Badge></td>
                    <td className="small dim">{s.details ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="dim small">No step log yet.</p>
          )}
        </div>
      )}

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Domains on this host</h2>
          <div className="spacer" />
          <Link className="btn small" href="/domains/new">Attach domain</Link>
        </div>
        {host.domains.length === 0 ? (
          <p className="dim small">No domains attached.</p>
        ) : (
          <table>
            <thead><tr><th>FQDN</th><th>Slug</th><th>TLS</th></tr></thead>
            <tbody>
              {host.domains.map((d) => (
                <tr key={d.id}>
                  <td className="mono">{d.fqdn}</td>
                  <td className="mono">{d.slug}</td>
                  <td>{d.tls ? <Badge tone="ok">yes</Badge> : <Badge tone="pending">no</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <HostStatsPanel hostId={host.id} />

      <Fail2banPanel hostId={host.id} />

      <div className="card">
        <h2>Recent deploys</h2>
        {host.deploy_logs.length === 0 ? (
          <p className="dim small">None.</p>
        ) : (
          <table>
            <thead><tr><th>When</th><th>Slug</th><th>Status</th><th>Message</th></tr></thead>
            <tbody>
              {host.deploy_logs.map((d) => (
                <tr key={d.id}>
                  <td className="mono small">{d.created_at.toISOString()}</td>
                  <td className="mono">{d.slug}</td>
                  <td><Badge tone={d.status === 'success' ? 'ok' : 'err'}>{d.status}</Badge></td>
                  <td className="small dim">{d.message ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
