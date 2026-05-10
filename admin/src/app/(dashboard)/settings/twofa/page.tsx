import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/session';
import { isEnforced } from '@/lib/twofa';
import { isSmtpConfigured } from '@/lib/twofa-mail';
import { getLocaleBundle } from '@/lib/ui-locale';
import EnableButton from './EnableButton';
import TotpButton from './TotpButton';

export const dynamic = 'force-dynamic';

export default async function TwoFactorSettingsPage() {
  const uid = await requireUserId();
  const setting = await prisma.twoFactorSetting.findUnique({ where: { user_id: uid } });
  const enforced = isEnforced();
  const smtp = isSmtpConfigured();
  // P2.1: read mode (email vs totp). Default 'email' for back-compat with rows
  // created before the v0.0.19 schema migration.
  const mode = (setting?.mode as 'email' | 'totp' | undefined) ?? 'email';
  const { s } = await getLocaleBundle();
  return (
    <>
      <h1>{s.pages.settingsTwofa}</h1>
      <p className="dim small">
        WECO supports two 2FA methods: <strong>authenticator app</strong> (TOTP, RFC 6238 — recommended,
        AAL2-class) or <strong>email one-time code</strong> (5-minute TTL). Pick one per account.
      </p>
      <div className="card" style={{ maxWidth: 640 }}>
        <p className="small">
          <strong>Per-account enforcement:</strong>{' '}
          <span style={{ color: '#16a34a' }}>
            Once you enable 2FA on an account, every future login on that
            account requires it — independent of the global flag below.
          </span>
        </p>
        <p className="small">
          <strong>Global enforcement (FF_REQUIRE_2FA):</strong>{' '}
          {enforced ? (
            <span style={{ color: '#16a34a' }}>On — accounts without 2FA cannot log in.</span>
          ) : (
            <span className="dim">Off — accounts that haven&apos;t opted in can still log in with password only.</span>
          )}
        </p>
        <p className="small">
          <strong>SMTP (email-2FA only):</strong>{' '}
          {smtp ? (
            <span style={{ color: '#16a34a' }}>Configured (SMTP_URL + SMTP_FROM set).</span>
          ) : (
            <span style={{ color: '#a16207' }}>Not configured — email codes only surface in the audit log.</span>
          )}
        </p>
        <hr style={{ margin: '16px 0', borderColor: 'var(--border)' }} />
        <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: 10 }}>
          Authenticator app (TOTP){mode === 'totp' && setting?.enabled ? ' — active' : ''}
        </h3>
        <TotpButton enabled={setting?.enabled ?? false} mode={mode} />
        <hr style={{ margin: '20px 0', borderColor: 'var(--border)' }} />
        <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: 10 }}>
          Email one-time code{mode === 'email' && setting?.enabled ? ' — active' : ''}
        </h3>
        <EnableButton enabled={mode === 'email' && (setting?.enabled ?? false)} smtpConfigured={smtp} />
      </div>
    </>
  );
}
