import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { authOptions } from '@/lib/auth';
import { touchActivity } from '@/lib/activity';
import { requireUserId } from '@/lib/session';
import { getLocaleBundle } from '@/lib/ui-locale';
import LocaleSwitcher from '@/lib/ui-locale/Switcher';
import { getBranding } from '@/lib/branding';
import { getCurrentRole } from '@/lib/roles';
import LicenseBanner from './components/LicenseBanner';
import CertExpiryBanner from './components/CertExpiryBanner';
import SignOutButton from './SignOutButton';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/login');
  // Stage 1: record that an authenticated user is live — the auto-update
  // worker reads this file's mtime to gate zero-activity updates.
  touchActivity();
  const uid = await requireUserId();
  const [{ locale, s }, branding, role] = await Promise.all([
    getLocaleBundle(),
    getBranding(),
    getCurrentRole(uid),
  ]);
  const isSuperadmin = role === 'superadmin';
  return (
    <div className="layout" style={{ ['--accent' as string]: branding.primary_color }}>
      <aside className="sidebar">
        <h1>{branding.product_name}</h1>
        <nav>
          <Link href="/dashboard">{s.nav.dashboard}</Link>
          <Link href="/hosts">{s.nav.hosts}</Link>
          <Link href="/sites">{s.nav.sites}</Link>
          <Link href="/domains">{s.nav.domains}</Link>
          <Link href="/audit">{s.nav.audit}</Link>
          {isSuperadmin && <Link href="/settings/users">{s.nav.users}</Link>}
          {isSuperadmin && <Link href="/settings/branding">{s.nav.branding}</Link>}
          {isSuperadmin && <Link href="/settings/admin-domain">{s.nav.adminDomain}</Link>}
          {isSuperadmin && <Link href="/settings/customers">{s.nav.customers}</Link>}
          <Link href="/settings/twofa">{s.nav.twofa}</Link>
          <Link href="/settings/password">{s.nav.password}</Link>
          <Link href="/system/license">{s.nav.license}</Link>
          {isSuperadmin && <Link href="/system/updates">{s.nav.updates}</Link>}
        </nav>
        <div style={{ marginTop: 20, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <p className="small dim" style={{ marginBottom: 4 }}>{s.sidebar.signedInAs}</p>
          <p className="small" style={{ wordBreak: 'break-all' }}>{session.user?.email}</p>
          <div style={{ marginTop: 8 }}>
            <SignOutButton label={s.sidebar.signOut} />
          </div>
          <LocaleSwitcher
            current={locale}
            labels={s.locales}
            languageLabel={s.sidebar.language}
          />
        </div>
      </aside>
      <main className="main">
        <LicenseBanner />
        <CertExpiryBanner />
        {children}
      </main>
    </div>
  );
}
