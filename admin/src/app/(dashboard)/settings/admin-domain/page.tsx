import { redirect } from 'next/navigation';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import { currentAdminDomain } from '@/lib/admin-domain';
import { getLocaleBundle } from '@/lib/ui-locale';
import AttachAdminDomainForm from './AttachAdminDomainForm';

export const dynamic = 'force-dynamic';

export default async function AdminDomainPage() {
  const uid = await requireUserId();
  const role = await getCurrentRole(uid);
  if (role !== 'superadmin') redirect('/dashboard');

  const { url, fqdn } = currentAdminDomain();
  const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim() || null;
  const { s } = await getLocaleBundle();

  return (
    <>
      <h1>{s.pages.settingsAdminDomain}</h1>
      <p className="dim small">{s.pages.settingsAdminDomainDescription}</p>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>{s.pages.settingsAdminDomainCurrentState}</h2>
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px' }}>
          <dt>NEXTAUTH_URL</dt>
          <dd className="mono small">{url || <span className="dim">— (unset)</span>}</dd>
          <dt>FQDN</dt>
          <dd className="mono">
            {fqdn ?? <span className="dim">{s.pages.settingsAdminDomainFqdnNone}</span>}
          </dd>
          <dt>Let&apos;s Encrypt registration email</dt>
          <dd className="mono small">
            {adminEmail ?? <span className="dim">{s.pages.settingsAdminDomainEmailMissing}</span>}
          </dd>
        </dl>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>{fqdn ? s.pages.settingsAdminDomainHeadingChange : s.pages.settingsAdminDomainHeadingAttach}</h2>
        <ol className="small dim" style={{ paddingLeft: 18, marginTop: 0 }}>
          <li>{s.pages.settingsAdminDomainStep1}</li>
          <li>{s.pages.settingsAdminDomainStep2}</li>
          <li>{s.pages.settingsAdminDomainStep3}</li>
          <li>{s.pages.settingsAdminDomainStep4}</li>
        </ol>
        <AttachAdminDomainForm
          adminEmail={adminEmail}
          currentFqdn={fqdn}
          strings={s.pages}
        />
      </div>
    </>
  );
}
