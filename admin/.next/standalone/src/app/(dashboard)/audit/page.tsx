import Link from 'next/link';
import { prisma } from '@/lib/db';
import { getLicenseStatus } from '@/lib/license';
import { getLocaleBundle } from '@/lib/ui-locale';

export const dynamic = 'force-dynamic';

/**
 * Stage 2 (v0.2.2 + v0.2.3) — audit log view with a "Logins only" filter.
 *
 * The filter is a simple query-string pill (`?filter=logins`). It narrows to
 * the login/logout + 2FA actions so operators can spot brute-force + 2FA
 * failure patterns at a glance.
 */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const { s } = await getLocaleBundle();
  const sp = await searchParams;
  const filter = sp.filter === 'logins' ? 'logins' : 'all';

  const loginActions = [
    'login',
    'logout',
    'login_failed',
    '2fa.enroll',
    '2fa.challenge_sent',
    '2fa.verify_failed',
    '2fa.verify_ok',
    '2fa.disabled',
  ];

  const where = filter === 'logins' ? { action: { in: loginActions } } : {};
  const events = await prisma.auditEvent.findMany({
    where,
    orderBy: { created_at: 'desc' },
    take: 200,
    include: { actor: { select: { email: true } } },
  });

  // v0.0.13 — the "Export CSV" button is only enabled if the customer's
  // license carries the `audit-export` feature flag. The API route also
  // enforces this server-side — the UI gate is there to avoid the button
  // being a dead click for customers who didn't pay for this tier.
  const license = await getLicenseStatus();
  const canExport =
    (license.kind === 'active' || license.kind === 'grace') &&
    license.entitlements.features.includes('audit-export');

  return (
    <>
      <h1>{s.pages.audit}</h1>
      <p className="dim small">{s.pages.auditDescription}</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Link
          href="/audit"
          className={`btn ${filter === 'all' ? '' : 'secondary'} small`}
          style={{ padding: '4px 12px' }}
        >
          {s.pages.auditFilterAll}
        </Link>
        <Link
          href="/audit?filter=logins"
          className={`btn ${filter === 'logins' ? '' : 'secondary'} small`}
          style={{ padding: '4px 12px' }}
        >
          {s.pages.auditFilterLogins}
        </Link>
        <div style={{ flex: 1 }} />
        {canExport ? (
          <a
            href={`/api/audit/export?filter=${filter}`}
            className="btn small secondary"
            style={{ padding: '4px 12px' }}
            title="Download the full audit log as CSV (RFC 4180). Included rows match the filter above. Writes an audit.export row."
          >
            {s.pages.auditExportCsv}
          </a>
        ) : (
          <span
            className="btn small secondary"
            style={{ padding: '4px 12px', opacity: 0.5, cursor: 'not-allowed' }}
            title="Export requires the audit-export feature on your license. Contact your licensor to enable it."
          >
            Export CSV (not on this license)
          </span>
        )}
      </div>
      <div className="card">
        {events.length === 0 ? (
          <p className="dim">{s.pages.auditEmpty}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{s.pages.auditColWhen}</th>
                <th>{s.pages.auditColActor}</th>
                <th>{s.pages.auditColIp}</th>
                <th>{s.pages.auditColAction}</th>
                <th>{s.pages.auditColTarget}</th>
                <th>{s.pages.auditColMeta}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td className="mono small">{e.created_at.toISOString()}</td>
                  <td className="small">{e.actor?.email ?? '—'}</td>
                  <td className="mono small">{e.ip ?? '—'}</td>
                  <td className="mono">{e.action}</td>
                  <td className="mono small">
                    {e.target_type ? `${e.target_type}:${e.target_id ?? ''}` : '—'}
                  </td>
                  <td>
                    {e.meta_json ? (
                      <pre style={{ margin: 0, maxWidth: 400, whiteSpace: 'pre-wrap' }}>
                        {JSON.stringify(e.meta_json, null, 2)}
                      </pre>
                    ) : (
                      <span className="dim">—</span>
                    )}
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
