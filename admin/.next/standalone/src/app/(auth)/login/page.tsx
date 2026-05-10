import { Suspense } from 'react';
import { getLocaleBundle } from '@/lib/ui-locale';
import { getBranding } from '@/lib/branding';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const [{ s }, branding] = await Promise.all([getLocaleBundle(), getBranding()]);
  // White-label the login view: operator-set product name wins over the
  // i18n fallback, operator-set tagline replaces the default copy.
  return (
    <Suspense fallback={null}>
      <LoginForm
        brand={branding.product_name}
        subtitleOverride={branding.login_tagline ?? undefined}
        strings={s.login}
      />
    </Suspense>
  );
}
