import Link from 'next/link';
import { prisma } from '@/lib/db';
import { Badge } from '@/components/common/Badge';
import { getLocaleBundle } from '@/lib/ui-locale';
import DetachButton from './DetachButton';
import DomainFaviconButton from './DomainFaviconButton';

export const dynamic = 'force-dynamic';

export default async function DomainsPage() {
  const { s } = await getLocaleBundle();
  const domains = await prisma.domain.findMany({
    orderBy: { created_at: 'desc' },
    include: { host: { select: { label: true, ip: true } } },
  });
  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>{s.pages.domainsList}</h1>
        <div className="spacer" />
        <Link className="btn" href="/domains/new">{s.pages.domainsAttach}</Link>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        {domains.length === 0 ? (
          <p className="dim">{s.pages.domainsEmpty}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{s.pages.domainsColFqdn}</th>
                <th>{s.pages.domainsColHost}</th>
                <th>{s.pages.domainsColSlug}</th>
                <th>{s.pages.domainsColTls}</th>
                <th>{s.pages.domainsColAttemptsToday}</th>
                <th>{s.pages.domainsColLastAttempt}</th>
                <th>{s.pages.domainsColFavicon}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {domains.map((d) => (
                <tr key={d.id}>
                  <td className="mono">{d.fqdn}</td>
                  <td>{d.host.label} <span className="dim small">({d.host.ip})</span></td>
                  <td className="mono">{d.slug}</td>
                  <td>{d.tls ? <Badge tone="ok">{s.pages.domainsTlsHttps}</Badge> : <Badge tone="pending">{s.pages.domainsTlsPending}</Badge>}</td>
                  <td className="mono">{d.attempts_today ?? 0}</td>
                  <td className="mono small">{d.last_attempt_at?.toISOString() ?? '—'}</td>
                  <td>
                    <DomainFaviconButton
                      hostId={d.host_id}
                      slug={d.slug}
                      strings={{
                        upload: s.pages.domainsFaviconUpload,
                        uploading: s.pages.domainsFaviconUploading,
                        ok: s.pages.domainsFaviconOk,
                        err: s.pages.domainsFaviconErr,
                      }}
                    />
                  </td>
                  <td>
                    <DetachButton
                      fqdn={d.fqdn}
                      strings={{
                        detachBtn: s.pages.confirmDetachDomainBtn,
                        titleTpl: s.pages.confirmDetachDomainTitleTpl,
                        bodyTpl: s.pages.confirmDetachDomainBodyTpl,
                        confirm: s.pages.confirmDetachDomainConfirm,
                        cancel: s.pages.confirmCancel,
                      }}
                    />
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
