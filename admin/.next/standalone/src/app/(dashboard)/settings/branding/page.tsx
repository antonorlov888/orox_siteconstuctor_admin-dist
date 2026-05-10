import { redirect } from 'next/navigation';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import { getBranding } from '@/lib/branding';
import { getLocaleBundle } from '@/lib/ui-locale';
import BrandingForm from './BrandingForm';

export const dynamic = 'force-dynamic';

export default async function BrandingPage() {
  const uid = await requireUserId();
  const role = await getCurrentRole(uid);
  if (role !== 'superadmin') {
    redirect('/dashboard');
  }
  const branding = await getBranding();
  const { s } = await getLocaleBundle();
  return (
    <>
      <h1>{s.pages.settingsBranding}</h1>
      <p className="dim small">
        White-label the admin UI for your firm. Changes take effect on the
        next page load for every signed-in admin. Only superadmins can edit
        this page.
      </p>
      <BrandingForm initial={branding} />
    </>
  );
}
