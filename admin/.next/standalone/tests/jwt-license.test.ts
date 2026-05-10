/**
 * License JWT — Ed25519 signature + kid pinning round-trip.
 *
 * Mirrors what `weco/jwt_signing.py` produces on the issuance server and
 * what `admin/src/lib/license.ts` verifies on a customer admin VM. We use
 * the `jose` library here so the test is library-independent (no coupling
 * to the runtime verifier's specific API).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { generateKeyPair, SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import type { KeyLike } from 'jose';

const KID = 'weco-test-kid-001';
const ISSUER = 'orox-admin-licensor';
const AUDIENCE = 'orox-admin';

let publicKey: KeyLike;
let privateKey: KeyLike;
let publicKeyB: KeyLike;

beforeAll(async () => {
  ({ publicKey, privateKey } = await generateKeyPair('EdDSA'));
  ({ publicKey: publicKeyB } = await generateKeyPair('EdDSA'));
});

async function mintLicenseJwt(claims: Record<string, unknown>): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT', kid: KID })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('7d')
    .setSubject('customer:test-spv')
    .sign(privateKey);
}

describe('License JWT — Ed25519 + kid', () => {
  it('mints and verifies a trial JWT round-trip', async () => {
    const jwt = await mintLicenseJwt({
      tier: 'trial',
      max_hosts: 1,
      max_admin_users: 1,
      features: [],
      license_id: 'LIC-TEST-001',
    });
    const { payload, protectedHeader } = await jwtVerify(jwt, publicKey, {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    expect(protectedHeader.kid).toBe(KID);
    expect(payload.tier).toBe('trial');
    expect(payload.max_hosts).toBe(1);
    expect(payload.sub).toBe('customer:test-spv');
  });

  it('refuses verification with a different public key (signature mismatch)', async () => {
    const jwt = await mintLicenseJwt({ tier: 'starter', max_hosts: 2, max_admin_users: 2 });
    await expect(
      jwtVerify(jwt, publicKeyB, { issuer: ISSUER, audience: AUDIENCE }),
    ).rejects.toBeInstanceOf(joseErrors.JWSSignatureVerificationFailed);
  });

  it('refuses verification when issuer mismatches (cross-product replay defence)', async () => {
    const jwt = await mintLicenseJwt({ tier: 'starter' });
    await expect(
      jwtVerify(jwt, publicKey, { issuer: 'wrong-issuer', audience: AUDIENCE }),
    ).rejects.toThrow();
  });

  it('refuses verification when audience mismatches', async () => {
    const jwt = await mintLicenseJwt({ tier: 'standard' });
    await expect(
      jwtVerify(jwt, publicKey, { issuer: ISSUER, audience: 'someone-elses-product' }),
    ).rejects.toThrow();
  });

  it('refuses an expired JWT', async () => {
    const expiredJwt = await new SignJWT({ tier: 'trial' })
      .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT', kid: KID })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 86400)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
      .setSubject('customer:test')
      .sign(privateKey);
    await expect(
      jwtVerify(expiredJwt, publicKey, { issuer: ISSUER, audience: AUDIENCE }),
    ).rejects.toBeInstanceOf(joseErrors.JWTExpired);
  });

  it('refuses a JWT with a tampered claim (signature check covers payload)', async () => {
    const jwt = await mintLicenseJwt({ tier: 'trial', max_hosts: 1 });
    // Surgically swap the payload's max_hosts to bypass the limit; signature
    // is over the original bytes so verification must fail.
    const [h, p, s] = jwt.split('.');
    const decoded = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    decoded.max_hosts = 9999;
    const tamperedP = Buffer.from(JSON.stringify(decoded)).toString('base64url').replace(/=+$/, '');
    const tampered = `${h}.${tamperedP}.${s}`;
    await expect(
      jwtVerify(tampered, publicKey, { issuer: ISSUER, audience: AUDIENCE }),
    ).rejects.toBeInstanceOf(joseErrors.JWSSignatureVerificationFailed);
  });
});
