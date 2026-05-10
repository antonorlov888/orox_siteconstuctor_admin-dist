/**
 * Stage 2 (v0.2.3) — email channel for 2FA challenge codes.
 *
 * Reuses the nodemailer transport pattern from notifier.ts. SMTP config is
 * optional: if SMTP_URL is empty and FF_REQUIRE_2FA is empty, we warn once
 * and skip — dev workflow keeps working. If FF_REQUIRE_2FA=1 and SMTP is
 * empty, enrollment surface refuses (see lib/twofa.ts + API routes).
 */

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
  };
}

function logUnconfiguredOnce(reason: string) {
  const flag = logUnconfiguredOnce as { warned?: boolean };
  if (flag.warned) return;
  flag.warned = true;
  console.warn(
    `[twofa-mail] ${reason} — 2FA challenge emails will NOT be delivered. ` +
      `Set SMTP_URL + SMTP_FROM in admin/.env. Codes are still issued (check the audit log).`
  );
}

/** Is SMTP configured enough to send mail? */
export function isSmtpConfigured(): boolean {
  const cfg = envConfig();
  return !!cfg.url && !!cfg.from;
}

/**
 * Send a 2FA challenge code to `to`. Swallows all errors — the API route
 * should surface "we emailed you a code" regardless so an attacker can't
 * probe whether an email is enrolled.
 */
export async function sendChallengeEmail(args: {
  to: string;
  code: string;
  ttlMinutes: number;
}): Promise<void> {
  const cfg = envConfig();
  if (!cfg.url || !cfg.from) {
    logUnconfiguredOnce('SMTP not configured');
    return;
  }
  const nm = await getNodemailer();
  if (!nm) {
    logUnconfiguredOnce('nodemailer module not installed');
    return;
  }

  const subject = `[ff-admin] sign-in code: ${args.code}`;
  const text = [
    `Your SPV admin sign-in code is ${args.code}.`,
    '',
    `Expires in ${args.ttlMinutes} minutes. Do not share it.`,
    'If you did not try to sign in, someone has your password — rotate it.',
    '',
    '— the admin login gate',
  ].join('\n');

  try {
    const transport = nm.createTransport(cfg.url);
    await transport.sendMail({ from: cfg.from, to: args.to, subject, text });
  } catch (err) {
    console.error('[twofa-mail] sendMail failed', err);
  }
}
