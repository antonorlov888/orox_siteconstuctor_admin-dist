/**
 * v0.0.37 — WebAuthn / FIDO2 (passkeys + roaming security keys).
 * Auditor's #6.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side. The vendor (NexaXT) ships the registration +
 *   authentication primitives; the customer's operator decides which
 *   users may register passkeys. Phishing-resistant AAL3 — banks
 *   require this for superadmin role.
 *
 * Wire (route handlers in app/api/auth/webauthn/*):
 *   POST /api/auth/webauthn/register/options    — get challenge
 *   POST /api/auth/webauthn/register/verify     — store credential
 *   POST /api/auth/webauthn/authenticate/options — get challenge
 *   POST /api/auth/webauthn/authenticate/verify  — mint sso-finish token
 *
 * Origin / RP ID:
 *   FF_WEBAUTHN_RP_ID       — usually the eTLD+1 (e.g. bank.example).
 *   FF_WEBAUTHN_RP_NAME     — display name shown in the OS prompt.
 *   FF_WEBAUTHN_ORIGIN      — full https origin (https://admin.bank.example).
 */

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { prisma } from './db';

// @simplewebauthn/server exports its types under
// `@simplewebauthn/server/script/deps` in some versions; we type-erase
// with `unknown` and let the verify functions validate at runtime.
type RegistrationResponseJSON = unknown;
type AuthenticationResponseJSON = unknown;

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

function rpId(): string {
  const v = (process.env.FF_WEBAUTHN_RP_ID ?? '').trim();
  if (!v) throw new Error('webauthn: FF_WEBAUTHN_RP_ID missing');
  return v;
}
function rpName(): string {
  return (process.env.FF_WEBAUTHN_RP_NAME ?? 'WECO Admin').trim();
}
function origin(): string {
  const v = (process.env.FF_WEBAUTHN_ORIGIN ?? '').trim();
  if (!v) throw new Error('webauthn: FF_WEBAUTHN_ORIGIN missing');
  return v;
}

async function storeChallenge(
  userId: string | null,
  kind: 'registration' | 'authentication',
  challenge: string,
): Promise<void> {
  await prisma.webAuthnChallenge.create({
    data: {
      user_id: userId,
      kind,
      challenge,
      expires_at: new Date(Date.now() + CHALLENGE_TTL_MS),
    },
  });
}

async function consumeChallenge(
  userId: string | null,
  kind: 'registration' | 'authentication',
  challenge: string,
): Promise<boolean> {
  const row = await prisma.webAuthnChallenge.findFirst({
    where: {
      user_id: userId,
      kind,
      challenge,
      expires_at: { gt: new Date() },
    },
    orderBy: { created_at: 'desc' },
  });
  if (!row) return false;
  await prisma.webAuthnChallenge.delete({ where: { id: row.id } });
  return true;
}

export interface RegistrationStartParams {
  userId: string;
  userName: string;
  displayName?: string;
}

export async function startRegistration(p: RegistrationStartParams) {
  const existing = await prisma.webAuthnCredential.findMany({
    where: { user_id: p.userId },
    select: { credential_id: true, transports: true },
  });
  const options = await generateRegistrationOptions({
    rpName: rpName(),
    rpID: rpId(),
    userName: p.userName,
    userDisplayName: p.displayName ?? p.userName,
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({
      id: c.credential_id,
      transports: c.transports as ('usb' | 'nfc' | 'ble' | 'internal' | 'hybrid')[],
    })),
    authenticatorSelection: {
      // Banks want hardware-backed; allow platform (Touch ID/Windows Hello)
      // and roaming (security keys). userVerification=required = AAL3.
      residentKey: 'preferred',
      userVerification: 'required',
    },
    supportedAlgorithmIDs: [-7, -257], // ES256, RS256
  });
  await storeChallenge(p.userId, 'registration', options.challenge);
  return options;
}

export async function finishRegistration(
  userId: string,
  response: RegistrationResponseJSON,
  deviceLabel: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  // The challenge to compare is in response.response.clientDataJSON; we
  // also re-validate against our stored challenge.
  const verification = await verifyRegistrationResponse({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    response: response as any,
    expectedChallenge: async (chal: string) => {
      return consumeChallenge(userId, 'registration', chal);
    },
    expectedOrigin: origin(),
    expectedRPID: rpId(),
    requireUserVerification: true,
  }).catch((err: Error) => ({ verified: false as const, error: err.message }));

  if (!verification.verified || !('registrationInfo' in verification) || !verification.registrationInfo) {
    return {
      ok: false,
      reason:
        ('error' in verification && typeof verification.error === 'string'
          ? verification.error
          : '') || 'webauthn: registration verification failed',
    };
  }
  const info = verification.registrationInfo;
  await prisma.webAuthnCredential.create({
    data: {
      user_id: userId,
      credential_id: info.credential.id,
      public_key: Buffer.from(info.credential.publicKey),
      counter: BigInt(info.credential.counter),
      transports: (info.credential.transports ?? []) as string[],
      device_label: deviceLabel.slice(0, 80),
      backup_eligible: info.credentialBackedUp,
      backup_state: info.credentialBackedUp,
      aaguid: info.aaguid ?? null,
    },
  });
  return { ok: true };
}

export async function startAuthentication(userId: string | null) {
  const credentials = userId
    ? await prisma.webAuthnCredential.findMany({
        where: { user_id: userId },
        select: { credential_id: true, transports: true },
      })
    : [];
  const options = await generateAuthenticationOptions({
    rpID: rpId(),
    userVerification: 'required',
    allowCredentials: credentials.map((c) => ({
      id: c.credential_id,
      transports: c.transports as ('usb' | 'nfc' | 'ble' | 'internal' | 'hybrid')[],
    })),
  });
  await storeChallenge(userId, 'authentication', options.challenge);
  return options;
}

export async function finishAuthentication(
  response: AuthenticationResponseJSON,
): Promise<{ ok: true; userId: string; credentialId: string } | { ok: false; reason: string }> {
  const credId = (response as { id?: string })?.id;
  if (!credId) return { ok: false, reason: 'webauthn: response.id missing' };
  const cred = await prisma.webAuthnCredential.findUnique({
    where: { credential_id: credId },
    select: {
      id: true,
      user_id: true,
      credential_id: true,
      public_key: true,
      counter: true,
      transports: true,
    },
  });
  if (!cred) return { ok: false, reason: 'webauthn: credential not found' };

  const verification = await verifyAuthenticationResponse({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    response: response as any,
    expectedChallenge: async (chal: string) =>
      consumeChallenge(cred.user_id, 'authentication', chal),
    expectedOrigin: origin(),
    expectedRPID: rpId(),
    credential: {
      id: cred.credential_id,
      publicKey: new Uint8Array(cred.public_key),
      counter: Number(cred.counter),
      transports: cred.transports as ('usb' | 'nfc' | 'ble' | 'internal' | 'hybrid')[],
    },
    requireUserVerification: true,
  }).catch((err: Error) => ({ verified: false as const, error: err.message }));

  if (
    !verification.verified ||
    !('authenticationInfo' in verification) ||
    !verification.authenticationInfo
  ) {
    return {
      ok: false,
      reason:
        ('error' in verification && typeof verification.error === 'string'
          ? verification.error
          : '') || 'webauthn: authentication verification failed',
    };
  }

  // Update counter for replay defense.
  await prisma.webAuthnCredential.update({
    where: { id: cred.id },
    data: {
      counter: BigInt(verification.authenticationInfo.newCounter),
      last_used_at: new Date(),
    },
  });

  return { ok: true, userId: cred.user_id, credentialId: cred.credential_id };
}

/** Periodic cleanup of expired challenges. Cron-friendly; idempotent. */
export async function pruneExpiredChallenges(): Promise<number> {
  const r = await prisma.webAuthnChallenge.deleteMany({
    where: { expires_at: { lt: new Date() } },
  });
  return r.count;
}
