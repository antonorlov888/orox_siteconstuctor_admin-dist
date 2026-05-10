/**
 * v0.0.35 — OIDC RP via openid-client. Auditor's #2.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer's IdP is the source of truth. We only ship the RP-side
 *   machinery: discovery, PKCE, JWKS rotation, JIT user provisioning.
 *
 * Routes:
 *   GET  /api/auth/oidc/login    — initiate Authorization Code + PKCE
 *   GET  /api/auth/oidc/callback — Authorization Code Grant
 *   GET  /api/auth/oidc/logout   — RP-Initiated Logout
 *
 * PKCE: S256, code_verifier in httpOnly+secure cookie (5-min TTL).
 * State: signed nonce, also cookie-bound, defends against CSRF on the
 * callback. JWKS is auto-rotated by openid-client's Issuer cache.
 */

import { Issuer, generators, type Client } from 'openid-client';
import { prisma } from './db';
import { decrypt } from './crypto';

export interface OidcClaims {
  sub: string;
  email: string;
  groups: string[];
  rawClaims: Record<string, unknown>;
}

let cachedClient: { client: Client; configHash: string; expiresAt: number } | null = null;

function configHash(c: {
  oidc_issuer_url: string | null;
  oidc_client_id: string | null;
  oidc_redirect_uri: string | null;
}): string {
  return [c.oidc_issuer_url ?? '', c.oidc_client_id ?? '', c.oidc_redirect_uri ?? ''].join('|');
}

export async function getOidcClient(): Promise<Client> {
  const cfg = await prisma.idpConfig.findUnique({ where: { id: 1 } });
  if (!cfg || cfg.mode !== 'oidc') {
    throw new Error('oidc: IdpConfig not in oidc mode. Configure via /settings/sso first.');
  }
  if (!cfg.oidc_issuer_url || !cfg.oidc_client_id || !cfg.oidc_redirect_uri) {
    throw new Error('oidc: IdpConfig missing issuer_url / client_id / redirect_uri');
  }
  const h = configHash(cfg);
  const now = Date.now();
  if (cachedClient && cachedClient.configHash === h && cachedClient.expiresAt > now) {
    return cachedClient.client;
  }

  // Discover the issuer: pulls /.well-known/openid-configuration + JWKS.
  const issuer = await Issuer.discover(cfg.oidc_issuer_url);

  let secret: string | undefined;
  if (cfg.oidc_client_secret_encrypted) {
    // IdpConfig singleton — domain-separated AAD prevents cross-table reuse. aad:'global'
    secret = decrypt(
      cfg.oidc_client_secret_encrypted,
      'idp_config|oidc_secret',
      cfg.key_version,
    );
  }

  const client = new issuer.Client({
    client_id: cfg.oidc_client_id,
    client_secret: secret,
    redirect_uris: [cfg.oidc_redirect_uri],
    response_types: ['code'],
    token_endpoint_auth_method: secret ? 'client_secret_post' : 'none',
  });

  // Cache for 1 hour. JWKS rotation is handled by openid-client's
  // Issuer.keystore which re-fetches lazily on signature mismatch.
  cachedClient = { client, configHash: h, expiresAt: now + 60 * 60 * 1000 };
  return client;
}

export interface OidcStartResult {
  authorizeUrl: string;
  codeVerifier: string;
  state: string;
}

/** Begin the Authorization Code + PKCE flow. */
export async function startOidc(): Promise<OidcStartResult> {
  const client = await getOidcClient();
  const codeVerifier = generators.codeVerifier();
  const codeChallenge = generators.codeChallenge(codeVerifier);
  const state = generators.state();
  const authorizeUrl = client.authorizationUrl({
    scope: 'openid email profile groups',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
  });
  return { authorizeUrl, codeVerifier, state };
}

/** Process the callback: exchange code, validate id_token, return claims. */
export async function processCallback(
  callbackUrl: string,
  storedCodeVerifier: string,
  storedState: string,
): Promise<OidcClaims> {
  const client = await getOidcClient();
  const params = client.callbackParams(callbackUrl);
  const cfg = await prisma.idpConfig.findUnique({ where: { id: 1 } });
  if (!cfg?.oidc_redirect_uri) throw new Error('oidc: redirect_uri missing');
  const tokens = await client.callback(cfg.oidc_redirect_uri, params, {
    code_verifier: storedCodeVerifier,
    state: storedState,
  });
  if (!tokens.id_token) throw new Error('oidc: id_token missing');
  const claims = tokens.claims();
  const sub = String(claims.sub);
  const email = String(claims.email ?? '').toLowerCase();
  if (!sub) throw new Error('oidc: sub missing');
  const rawGroups = (claims as { groups?: unknown }).groups;
  const groups = Array.isArray(rawGroups)
    ? rawGroups.map(String)
    : typeof rawGroups === 'string'
      ? [rawGroups]
      : [];
  return { sub, email, groups, rawClaims: claims as Record<string, unknown> };
}

/** Map OIDC claims to a User row, JIT-creating if allowed. */
export async function findOrCreateUserFromOidc(claims: OidcClaims): Promise<{
  userId: string;
  role: string;
}> {
  const cfg = await prisma.idpConfig.findUnique({ where: { id: 1 } });
  if (!cfg) throw new Error('oidc: IdpConfig missing');

  const existing = await prisma.user.findFirst({
    where: { external_idp_subject: claims.sub, external_idp_mode: 'oidc' },
    select: { id: true, role: true, locked_until: true },
  });
  if (existing) {
    if (existing.locked_until && existing.locked_until.getTime() > Date.now()) {
      throw new Error('oidc: user is locked');
    }
    return { userId: existing.id, role: existing.role };
  }

  const byEmail = await prisma.user.findUnique({ where: { email: claims.email } });
  if (byEmail) {
    await prisma.user.update({
      where: { id: byEmail.id },
      data: {
        external_idp_subject: claims.sub,
        external_idp_mode: 'oidc',
      },
    });
    return { userId: byEmail.id, role: byEmail.role };
  }

  const domain = claims.email.split('@')[1] ?? '';
  const allowed = (cfg.jit_allowed_domains ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length > 0 && !allowed.includes(domain)) {
    throw new Error(`oidc: JIT refused — domain '${domain}' not in allowed list`);
  }

  const map = (cfg.group_role_map as Record<string, string> | null) ?? {};
  let role = 'operator';
  for (const g of claims.groups) {
    const mapped = map[g];
    if (mapped === 'superadmin') {
      role = 'superadmin';
      break;
    }
    if (mapped === 'admin' && role === 'operator') role = 'admin';
  }

  const placeholder =
    '$2a$12$placeholder.no.local.password.path.for.idp.created.user.kx';
  const created = await prisma.user.create({
    data: {
      email: claims.email,
      password_hash: placeholder,
      role,
      external_idp_subject: claims.sub,
      external_idp_mode: 'oidc',
    },
    select: { id: true, role: true },
  });
  return { userId: created.id, role: created.role };
}

export function _resetOidcCache(): void {
  cachedClient = null;
}

/** v0.0.35 — sealed-mode SSO-only flag. When FF_SSO_ONLY=1, password
 *  login is refused; only SAML/OIDC paths can issue sessions. */
export function isSsoOnly(): boolean {
  return process.env.FF_SSO_ONLY === '1';
}
