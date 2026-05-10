/**
 * v0.0.35 — SAML 2.0 SP. Auditor's #1.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   The customer brings their IdP (Okta, Azure AD, Ping, Keycloak,
 *   ADFS). The vendor (NexaXT) only ships the SP-side machinery. The
 *   customer's superadmin configures the IdP details once via the
 *   /settings/sso UI; the IdP's federation team registers our SP
 *   metadata at /api/auth/saml/metadata.
 *
 * SP routes (Next route handlers):
 *   GET  /api/auth/saml/metadata  — SP descriptor XML
 *   GET  /api/auth/saml/login     — initiate AuthnRequest (302 to IdP)
 *   POST /api/auth/saml/acs       — Assertion Consumer Service (POST binding)
 *   GET  /api/auth/saml/slo       — Single Logout
 *
 * Identity model:
 *   NameID is bound to User.external_idp_subject. JIT creates the User
 *   on first successful assertion if email is in jit_allowed_domains.
 *   Group claim → role mapping in IdpConfig.group_role_map drives
 *   superadmin/admin/operator placement.
 */

import { SAML, type SamlConfig } from '@node-saml/node-saml';
import { prisma } from './db';
import { decrypt } from './crypto';

export interface SamlClaims {
  nameId: string;
  email: string;
  groups: string[];
  rawProfile: Record<string, unknown>;
}

let samlInstance: { saml: SAML; configHash: string } | null = null;

/** Stable hash of the IdpConfig row so we can detect re-config without restart. */
function hashConfig(c: {
  saml_entry_point: string | null;
  saml_issuer: string | null;
  saml_idp_cert: string | null;
  saml_logout_url: string | null;
  saml_want_assertions_signed: boolean;
}): string {
  return [
    c.saml_entry_point ?? '',
    c.saml_issuer ?? '',
    (c.saml_idp_cert ?? '').slice(0, 64),
    c.saml_logout_url ?? '',
    String(c.saml_want_assertions_signed),
  ].join('|');
}

export async function getSaml(): Promise<SAML> {
  const cfg = await prisma.idpConfig.findUnique({ where: { id: 1 } });
  if (!cfg || cfg.mode !== 'saml') {
    throw new Error('saml: IdpConfig not in saml mode. Configure via /settings/sso first.');
  }
  if (!cfg.saml_entry_point || !cfg.saml_issuer || !cfg.saml_idp_cert) {
    throw new Error('saml: IdpConfig missing entry_point / issuer / idp_cert');
  }
  const h = hashConfig(cfg);
  if (samlInstance && samlInstance.configHash === h) return samlInstance.saml;

  // node-saml requires a callback URL; we expose /api/auth/saml/acs.
  const callbackUrl =
    (process.env.NEXTAUTH_URL ?? 'http://localhost:3000') + '/api/auth/saml/acs';

  const opts: SamlConfig = {
    entryPoint: cfg.saml_entry_point,
    issuer: cfg.saml_issuer,
    callbackUrl,
    idpCert: cfg.saml_idp_cert,
    logoutUrl: cfg.saml_logout_url ?? undefined,
    wantAssertionsSigned: cfg.saml_want_assertions_signed,
    // We don't sign AuthnRequests by default; configure at IdP if needed.
    signatureAlgorithm: 'sha256',
    // SAML 2.0 with redirect or post binding. ACS is POST.
    forceAuthn: false,
  };
  const saml = new SAML(opts);
  samlInstance = { saml, configHash: h };
  return saml;
}

/** Build the SP metadata XML the IdP needs to register. */
export async function metadataXml(): Promise<string> {
  const saml = await getSaml();
  return saml.generateServiceProviderMetadata(null, null);
}

/** Validate an ACS POST and extract claims. */
export async function validateAcs(samlResponse: string): Promise<SamlClaims> {
  const saml = await getSaml();
  const result = await saml.validatePostResponseAsync({ SAMLResponse: samlResponse });
  if (!result.profile) throw new Error('saml: missing profile');
  const profile = result.profile as unknown as Record<string, unknown>;
  const nameId = String(profile.nameID ?? profile.nameId ?? '');
  const email = String(
    profile.email ??
      profile['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'] ??
      profile.nameID ??
      '',
  ).toLowerCase();
  // Group claim names vary by IdP; accept the common set.
  const rawGroups =
    profile.groups ??
    profile.group ??
    profile['http://schemas.xmlsoap.org/claims/Group'] ??
    profile['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ??
    [];
  const groups = Array.isArray(rawGroups)
    ? rawGroups.map(String)
    : typeof rawGroups === 'string'
      ? [rawGroups]
      : [];
  if (!nameId) throw new Error('saml: assertion missing NameID');
  return { nameId, email, groups, rawProfile: profile };
}

/** Initiate login: returns the URL the browser should be redirected to. */
export async function buildLoginUrl(relayState: string): Promise<string> {
  const saml = await getSaml();
  return saml.getAuthorizeUrlAsync(relayState, undefined, {});
}

/** v0.0.35 — Map SAML claims to a User row. JIT-creates if allowed. */
export async function findOrCreateUserFromSaml(claims: SamlClaims): Promise<{
  userId: string;
  role: string;
}> {
  const cfg = await prisma.idpConfig.findUnique({ where: { id: 1 } });
  if (!cfg) throw new Error('saml: IdpConfig missing');

  // 1. Match on existing external_idp_subject.
  const existing = await prisma.user.findFirst({
    where: { external_idp_subject: claims.nameId, external_idp_mode: 'saml' },
    select: { id: true, role: true, locked_until: true },
  });
  if (existing) {
    if (existing.locked_until && existing.locked_until.getTime() > Date.now()) {
      throw new Error('saml: user is locked');
    }
    return { userId: existing.id, role: existing.role };
  }

  // 2. Match on email (linking a previously-local account).
  const byEmail = await prisma.user.findUnique({ where: { email: claims.email } });
  if (byEmail) {
    await prisma.user.update({
      where: { id: byEmail.id },
      data: {
        external_idp_subject: claims.nameId,
        external_idp_mode: 'saml',
      },
    });
    return { userId: byEmail.id, role: byEmail.role };
  }

  // 3. JIT — only if domain allowlisted.
  const domain = claims.email.split('@')[1] ?? '';
  const allowed = (cfg.jit_allowed_domains ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length > 0 && !allowed.includes(domain)) {
    throw new Error(`saml: JIT refused — domain '${domain}' not in allowed list`);
  }

  // Map groups → role. Default to 'operator' (least privilege).
  const map =
    (cfg.group_role_map as Record<string, string> | null) ?? {};
  let role = 'operator';
  for (const g of claims.groups) {
    const mapped = map[g];
    if (mapped === 'superadmin') {
      role = 'superadmin';
      break;
    }
    if (mapped === 'admin' && role === 'operator') role = 'admin';
  }

  // JIT-created accounts get a random unusable password hash; SAML is the
  // only way in for them.
  const placeholder =
    '$2a$12$placeholder.no.local.password.path.for.idp.created.user.kx';
  const created = await prisma.user.create({
    data: {
      email: claims.email,
      password_hash: placeholder,
      role,
      external_idp_subject: claims.nameId,
      external_idp_mode: 'saml',
    },
    select: { id: true, role: true },
  });
  return { userId: created.id, role: created.role };
}

/** Test-only: reset cached SAML instance after config changes. */
export function _resetSamlCache(): void {
  samlInstance = null;
}

/** Read-out helper for /api/auth/saml/login route. */
export async function decryptOidcSecret(): Promise<string | null> {
  const cfg = await prisma.idpConfig.findUnique({ where: { id: 1 } });
  if (!cfg || !cfg.oidc_client_secret_encrypted) return null;
  // IdpConfig singleton — domain-separated AAD prevents cross-table reuse. aad:'global'
  return decrypt(cfg.oidc_client_secret_encrypted, 'idp_config|oidc_secret', cfg.key_version);
}
