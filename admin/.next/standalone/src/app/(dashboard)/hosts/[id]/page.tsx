import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import { getLocaleBundle } from '@/lib/ui-locale';
import type { UIStrings } from '@/lib/ui-locale';
import ResumeButton from './ResumeButton';
import DeleteButton from './DeleteButton';
import Fail2banPanel from './Fail2banPanel';
import HostStatsPanel from './HostStatsPanel';
import HostVisitorsPanel from './HostVisitorsPanel';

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

/**
 * v0.0.130 — bootstrap.sh emits English status keywords like "ok", "skipped",
 * "active", etc. Map the small set we actually see to a translated label.
 * Anything we don't recognise falls through to the raw string so unexpected
 * server output is never lost.
 */
function bootstrapStepStatusLabel(raw: string, p: UIStrings['pages']): string {
  switch (raw) {
    case 'ok': return p.hostBootstrapStepStatusOk;
    case 'failed': return p.hostBootstrapStepStatusFailed;
    case 'skipped': return p.hostBootstrapStepStatusSkipped;
    case 'active': return p.hostBootstrapStepStatusActive;
    case 'ready': return p.hostBootstrapStepStatusReady;
    case 'reloaded': return p.hostBootstrapStepStatusReloaded;
    case 'running': return p.hostBootstrapStepStatusRunning;
    case 'pending': return p.hostsBootstrapStatePending;
    default: return raw;
  }
}

function deployStatusLabel(raw: string, p: UIStrings['pages']): string {
  if (raw === 'success') return p.hostDeployStatusSuccess;
  if (raw === 'failed' || raw === 'error') return p.hostDeployStatusError;
  return raw;
}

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
  const { s } = await getLocaleBundle();

  const log = (host.bootstrap_log_json as null | {
    steps?: { step: string; status: string; details?: string }[];
    error?: string;
  }) ?? null;

  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>{host.label}</h1>
        <Badge tone={host.status === 'active' ? 'ok' : host.status === 'error' ? 'err' : 'pending'}>
          {statusLabel(host.status, s.pages)}
        </Badge>
        <div className="spacer" />
        <ResumeButton
          hostId={host.id}
          label={s.pages.hostDetailResumeBootstrap}
          busyLabel={`${s.pages.hostDetailResumeBootstrap}…`}
        />
        <DeleteButton
          hostId={host.id}
          strings={{
            removeBtn: s.pages.confirmRemoveHostBtn,
            removingBtn: `${s.pages.confirmRemoveHostBtn}…`,
            title: s.pages.confirmRemoveHostTitle,
            body: s.pages.confirmRemoveHostBody,
            confirm: s.pages.confirmRemoveHostConfirm,
            cancel: s.pages.confirmCancel,
          }}
        />
      </div>

      <div className="card">
        <h2>{s.pages.hostDetailDetails}</h2>
        <table>
          <tbody>
            <tr><th>{s.pages.hostDetailIp}</th><td className="mono">{host.ip}</td></tr>
            <tr><th>{s.pages.hostDetailSshPort}</th><td className="mono">{host.ssh_port}</td></tr>
            <tr><th>{s.pages.hostDetailBootstrap}</th><td><Badge tone={host.bootstrap_state === 'ok' ? 'ok' : host.bootstrap_state.startsWith('failed') ? 'err' : 'pending'}>{bootstrapStateLabel(host.bootstrap_state, s.pages)}</Badge></td></tr>
            <tr><th>{s.pages.hostDetailRendererVersion}</th><td className="mono">{host.renderer_version ?? '—'}</td></tr>
            <tr><th>{s.pages.hostDetailSupportedSchemas}</th><td className="mono">{host.supported_schema_versions.join(',') || '—'}</td></tr>
            <tr><th>{s.pages.hostDetailCreated}</th><td className="mono small">{host.created_at.toISOString()}</td></tr>
            <tr><th>{s.pages.hostDetailCredentials}</th><td className="dim small">{s.pages.hostDetailCredentialsValue.replace('{version}', String(host.key_version))}</td></tr>
            {/* F-01: show the captured ed25519 host-key fingerprint. Once set,
                subsequent SSH connects fail closed on mismatch. */}
            <tr><th>{s.pages.hostDetailSshHostKey}</th><td className="mono small">{host.host_key_fingerprint ?? <span className="dim">{s.pages.hostDetailNotYetCaptured}</span>}</td></tr>
            <tr><th>{s.pages.hostDetailPinnedCommit}</th><td className="mono small">{host.expected_commit ?? <span className="dim">{s.pages.hostDetailNotYetSet}</span>}</td></tr>
          </tbody>
        </table>
      </div>

      {log && (
        <div className="card">
          <h2>{s.pages.hostDetailBootstrapSteps}</h2>
          {log.error && <p className="error small">{log.error}</p>}
          {log.steps && log.steps.length > 0 ? (
            <table>
              <thead><tr><th>{s.pages.hostDetailColStep}</th><th>{s.pages.hostDetailColStatus}</th><th>{s.pages.hostDetailColDetails}</th></tr></thead>
              <tbody>
                {log.steps.map((step, i) => (
                  <tr key={i}>
                    <td className="mono">{step.step}</td>
                    <td><Badge tone={step.status === 'ok' ? 'ok' : step.status === 'failed' ? 'err' : 'pending'}>{bootstrapStepStatusLabel(step.status, s.pages)}</Badge></td>
                    {/* Server-emitted detail messages stay in EN inside <code> —
                        translating a free-form sentence pre-bake would be
                        lossy. The localised badge above tells the operator
                        what the raw text means. */}
                    <td className="small dim"><code>{step.details ?? ''}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="dim small">{s.pages.hostDetailNoSteps}</p>
          )}
        </div>
      )}

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>{s.pages.hostDetailDomainsOn}</h2>
          <div className="spacer" />
          <Link className="btn small" href="/domains/new">{s.pages.domainsAttach}</Link>
        </div>
        {host.domains.length === 0 ? (
          <p className="dim small">{s.pages.hostDetailNoDomains}</p>
        ) : (
          <table>
            <thead><tr><th>{s.pages.hostDetailColFqdn}</th><th>{s.pages.hostDetailColSlug}</th><th>{s.pages.hostDetailColTls}</th></tr></thead>
            <tbody>
              {host.domains.map((d) => (
                <tr key={d.id}>
                  <td className="mono">{d.fqdn}</td>
                  <td className="mono">{d.slug}</td>
                  <td>{d.tls ? <Badge tone="ok">{s.pages.hostDetailColYes}</Badge> : <Badge tone="pending">{s.pages.hostDetailColNo}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <HostStatsPanel hostId={host.id} strings={s.pages} />

      <HostVisitorsPanel hostId={host.id} strings={s.pages} />

      <Fail2banPanel hostId={host.id} strings={s.pages} />

      <div className="card">
        <h2>{s.pages.hostDetailRecentDeploys}</h2>
        {host.deploy_logs.length === 0 ? (
          <p className="dim small">{s.pages.hostDetailNoDeploys}</p>
        ) : (
          <table>
            <thead><tr><th>{s.pages.dashboardColWhen}</th><th>{s.pages.hostDetailColSlug}</th><th>{s.pages.dashboardColStatus}</th><th>{s.pages.dashboardColMessage}</th></tr></thead>
            <tbody>
              {host.deploy_logs.map((d) => (
                <tr key={d.id}>
                  <td className="mono small">{d.created_at.toISOString()}</td>
                  <td className="mono">{d.slug}</td>
                  <td><Badge tone={d.status === 'success' ? 'ok' : 'err'}>{deployStatusLabel(d.status, s.pages)}</Badge></td>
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
