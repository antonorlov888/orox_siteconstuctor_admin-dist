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
      <p className="dim small">{s.pages.settingsTwofaDescription}</p>
      <div className="card" style={{ maxWidth: 640 }}>
        <p className="small">
          <strong>{s.pages.settingsTwofaPerAccountLabel}</strong>{' '}
          <span style={{ color: '#16a34a' }}>{s.pages.settingsTwofaPerAccountText}</span>
        </p>
        <p className="small">
          <strong>{s.pages.settingsTwofaGlobalLabel}</strong>{' '}
          {enforced ? (
            <span style={{ color: '#16a34a' }}>{s.pages.settingsTwofaGlobalOn}</span>
          ) : (
            <span className="dim">{s.pages.settingsTwofaGlobalOff}</span>
          )}
        </p>
        <p className="small">
          <strong>{s.pages.settingsTwofaSmtpLabel}</strong>{' '}
          {smtp ? (
            <span style={{ color: '#16a34a' }}>{s.pages.settingsTwofaSmtpConfigured}</span>
          ) : (
            <span style={{ color: '#a16207' }}>{s.pages.settingsTwofaSmtpNotConfigured}</span>
          )}
        </p>
        <hr style={{ margin: '16px 0', borderColor: 'var(--border)' }} />
        <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: 10 }}>
          {s.pages.settingsTwofaTotpHeading}{mode === 'totp' && setting?.enabled ? s.pages.settingsTwofaTotpActiveSuffix : ''}
        </h3>
        <TotpButton enabled={setting?.enabled ?? false} mode={mode} strings={s.pages} />
        <hr style={{ margin: '20px 0', borderColor: 'var(--border)' }} />
        <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: 10 }}>
          {s.pages.settingsTwofaEmailHeading}{mode === 'email' && setting?.enabled ? s.pages.settingsTwofaEmailActiveSuffix : ''}
        </h3>
        <EnableButton enabled={mode === 'email' && (setting?.enabled ?? false)} smtpConfigured={smtp} strings={s.pages} />
      </div>
    </>
  );
}
