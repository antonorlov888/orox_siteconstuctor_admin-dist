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
      <p className="dim small">
        Attach an FQDN to the admin control plane and switch from the
        self-signed bootstrap URL to a Let&apos;s Encrypt-issued HTTPS cert.
      </p>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>Current state</h2>
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px' }}>
          <dt>NEXTAUTH_URL</dt>
          <dd className="mono small">{url || <span className="dim">— (unset)</span>}</dd>
          <dt>FQDN</dt>
          <dd className="mono">
            {fqdn ?? <span className="dim">none — admin still on bootstrap URL</span>}
          </dd>
          <dt>Let&apos;s Encrypt registration email</dt>
          <dd className="mono small">
            {adminEmail ?? <span className="dim">— (ADMIN_EMAIL missing in .env)</span>}
          </dd>
        </dl>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>{fqdn ? 'Re-attach or change domain' : 'Attach a domain'}</h2>
        <ol className="small dim" style={{ paddingLeft: 18, marginTop: 0 }}>
          <li>
            At your DNS registrar, create an A record from the FQDN to this
            VM&apos;s public IP.
          </li>
          <li>
            Wait until the record propagates to public resolvers (usually
            1–5 min). You can verify with{' '}
            <code>nslookup &lt;fqdn&gt; 1.1.1.1</code>.
          </li>
          <li>
            Submit the form. Admin will rewrite the nginx <code>server_name</code>,
            run <code>certbot --nginx</code>, update <code>NEXTAUTH_URL</code>,
            and restart itself.
          </li>
          <li>
            <strong>Your current session will end.</strong> Log back in at the
            new URL when admin reappears.
          </li>
        </ol>
        <AttachAdminDomainForm
          adminEmail={adminEmail}
          currentFqdn={fqdn}
        />
      </div>
    </>
  );
}
