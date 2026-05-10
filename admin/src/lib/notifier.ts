/**
 * Stage 1: email notifier for auto-update failures.
 *
 * Uses `nodemailer.createTransport(SMTP_URL)`, e.g.
 *   SMTP_URL=smtps://user:pass@smtp.example.com:465
 *   SMTP_URL=smtp://localhost:1025        (local dev / mailhog)
 *
 * Env contract:
 *   SMTP_URL            — nodemailer URL; empty => no-op (with a warning)
 *   SMTP_FROM           — From: header (e.g. "SPV Admin <noreply@example.com>")
 *   ADMIN_NOTIFY_EMAIL  — single recipient for update failures
 *
 * Unset envs are NOT fatal — local dev mustn't break because SMTP isn't
 * configured. We log one warning at the first send attempt and return.
 */

// nodemailer is a runtime-only dep; do not bundle server-side helpers into
// client code. Dynamic import avoids pulling it into places that don't need
// it (e.g. the React banner). We type the subset we use so the rest of
// this file gets full intellisense without depending on @types/nodemailer
// at typecheck time (CI typecheck runs before `npm install` in some paths).
interface NodemailerLike {
  createTransport(url: string): {
    sendMail(opts: {
      from: string;
      to: string;
      subject: string;
      text: string;
    }): Promise<unknown>;
  };
}

let _nm: NodemailerLike | null = null;
async function getNodemailer(): Promise<NodemailerLike | null> {
  if (_nm) return _nm;
  try {
    // `as string` defers the module-specifier check so this file still
    // typechecks on machines where @types/nodemailer isn't installed yet
    // (nodemailer is declared in package.json; install happens downstream).
    const mod = (await import('nodemailer' as string)) as unknown as
      | NodemailerLike
      | { default?: NodemailerLike };
    _nm = (mod as { default?: NodemailerLike }).default ?? (mod as NodemailerLike);
    return _nm;
  } catch {
    return null;
  }
}

function envConfig() {
  return {
    url: process.env.SMTP_URL ?? '',
    from: process.env.SMTP_FROM ?? '',
    to: process.env.ADMIN_NOTIFY_EMAIL ?? '',
  };
}

function logUnconfiguredOnce(reason: string) {
  if ((logUnconfiguredOnce as { warned?: boolean }).warned) return;
  (logUnconfiguredOnce as { warned?: boolean }).warned = true;
  console.warn(
    `[notifier] ${reason} — update-failure emails will NOT be sent. ` +
      `Set SMTP_URL, SMTP_FROM, ADMIN_NOTIFY_EMAIL in admin/.env to enable.`
  );
}

export interface UpdateFailedNotification {
  tag: string;
  error: string;
  rolledBack: boolean;
  previousTag?: string | null;
  step?: string;
}

/**
 * Send a failure email. Swallows all errors — this is best-effort. The
 * dashboard banner is the authoritative in-product surface.
 */
export async function notifyUpdateFailed(
  n: UpdateFailedNotification
): Promise<void> {
  const cfg = envConfig();
  if (!cfg.url || !cfg.from || !cfg.to) {
    logUnconfiguredOnce('SMTP not configured');
    return;
  }
  const nm = await getNodemailer();
  if (!nm) {
    logUnconfiguredOnce('nodemailer module not installed');
    return;
  }

  const subject = `[ff-admin] update ${n.tag} ${n.rolledBack ? 'rolled back' : 'failed'}`;
  const lines = [
    `An auto-update attempt for admin tag ${n.tag} did not succeed.`,
    '',
    `Status:       ${n.rolledBack ? 'rolled back to previous release' : 'FAILED (no rollback performed)'}`,
    `Step:         ${n.step ?? 'unknown'}`,
    n.previousTag ? `Previous tag: ${n.previousTag}` : '',
    '',
    'Error detail:',
    n.error.slice(0, 4000),
    '',
    '— the admin update runner',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const transport = nm.createTransport(cfg.url);
    await transport.sendMail({
      from: cfg.from,
      to: cfg.to,
      subject,
      text: lines,
    });
  } catch (err) {
    // Never throw from the notifier. The runner still needs to write its
    // final state to Postgres.
    console.error('[notifier] sendMail failed', err);
  }
}
