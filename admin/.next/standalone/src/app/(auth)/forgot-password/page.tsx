import { getBranding } from '@/lib/branding';
import ForgotPasswordForm from './ForgotPasswordForm';

export const dynamic = 'force-dynamic';

export default async function ForgotPasswordPage() {
  const branding = await getBranding();
  return (
    <main style={{ maxWidth: 480, margin: '64px auto', padding: '0 16px' }}>
      <h1 style={{ marginBottom: 8 }}>{branding.product_name}</h1>
      <h2 style={{ fontSize: '1rem', fontWeight: 600, marginTop: 0 }}>
        Reset password via 2FA
      </h2>
      <p className="dim small" style={{ marginTop: 8 }}>
        If your account has 2FA enabled, you can reset your password using
        the code from your authenticator app or email. Without 2FA, ask
        your superadmin to reset it via the <code>add-admin</code> CLI.
      </p>
      <ForgotPasswordForm />
    </main>
  );
}
