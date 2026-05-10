import type { NextAuthOptions, User as NextAuthUser } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from './db';
import { audit } from './audit';
import {
  ACCOUNT_LOCKOUT_MS,
  ACCOUNT_LOCKOUT_THRESHOLD,
  recordIpAttempt,
} from './rate-limit';
import { recordLogin } from './login-history';
import { recordFailedLogin } from './anomaly';
import {
  INTERMEDIATE_COOKIE_2FA_OK,
  isEnforced as is2faEnforced,
  isEnrolledAndEnabled,
  verifyIntermediateToken,
} from './twofa';

/**
 * NextAuth options — credentials provider only (email + password, bcrypt).
 * Sessions are JWT so we don't need a Session table in Prisma.
 *
 * Phase 1 has a single role ("admin"). Additional roles come in Phase 3.
 *
 * F-05: login rate limiting + account lockout.
 *   - Per-IP: recordIpAttempt() allows up to 10 attempts per 15 min. Extra
 *     attempts short-circuit to null without touching the DB (phase-1: in-
 *     memory LRU; phase-2: Redis).
 *   - Per-account: 5 consecutive failures -> User.locked_until = now + 15min.
 *     authorize() refuses during the lockout window even if the password is
 *     correct. Successful login resets failed_attempts to 0.
 */
export const authOptions: NextAuthOptions = {
  session: { strategy: 'jwt', maxAge: 60 * 60 * 8 },
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, req): Promise<NextAuthUser | null> {
        const headers = req?.headers as Record<string, string | string[] | undefined> | undefined;
        const ip = extractIp(headers);
        const ua = extractUa(headers);
        const rate = await recordIpAttempt(ip);
        if (!rate.allowed) {
          await audit({
            ip,
            action: 'login_failed',
            meta: {
              email: credentials?.email?.toLowerCase?.() ?? null,
              reason: 'ip_rate_limited',
              attempts: rate.attempts,
            },
          });
          return null;
        }

        if (!credentials?.email || !credentials?.password) return null;
        const email = credentials.email.toLowerCase();
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) {
          await audit({
            ip,
            action: 'login_failed',
            meta: { email, reason: 'no_user' },
          });
          return null;
        }

        // Lockout check BEFORE bcrypt — returning null here avoids leaking
        // timing that would differ from the "wrong password" branch. We still
        // compare the bcrypt hash to keep the response time comparable.
        const now = Date.now();
        const locked = user.locked_until && user.locked_until.getTime() > now;
        if (locked) {
          // Exercise bcrypt so locked vs unlocked paths take similar time.
          try { await bcrypt.compare(credentials.password, user.password_hash); } catch { /* swallow */ }
          await audit({
            actorUserId: user.id,
            ip,
            action: 'login_failed',
            meta: {
              email: user.email,
              reason: 'account_locked',
              locked_until: user.locked_until?.toISOString(),
            },
          });
          return null;
        }

        const ok = await bcrypt.compare(credentials.password, user.password_hash);
        if (!ok) {
          const nextFailed = user.failed_attempts + 1;
          const shouldLock = nextFailed >= ACCOUNT_LOCKOUT_THRESHOLD;
          const lockedUntil = shouldLock
            ? new Date(Date.now() + ACCOUNT_LOCKOUT_MS)
            : null;
          await prisma.user.update({
            where: { id: user.id },
            data: {
              failed_attempts: shouldLock ? 0 : nextFailed,
              locked_until: lockedUntil,
            },
          });
          await audit({
            actorUserId: user.id,
            ip,
            action: 'login_failed',
            meta: {
              email: user.email,
              reason: 'bad_password',
              failed_attempts: nextFailed,
              locked_until: lockedUntil?.toISOString(),
            },
          });
          // Stage 2: record the failure in LoginEvent too (familiar-IP
          // logic only consults success=true rows, but we want a full
          // history for the audit UI).
          await recordLogin({ userId: user.id, ip, ua, success: false });
          // v0.0.37 — anomaly: failed-login burst from this IP.
          await recordFailedLogin(ip).catch(() => undefined);
          return null;
        }

        // v0.0.45 — 2FA enforcement fix. Pre-fix this was
        //   needs2fa = is2faEnforced() && isEnrolledAndEnabled(...)
        // which silently bypassed 2FA for opt-in users whenever the global
        // FF_REQUIRE_2FA env was unset. A user could enable 2FA in settings
        // and still log in from a different machine with password alone —
        // exactly the bug a user reported on 2026-04-27. Per-user opt-in
        // MUST enforce on every login. is2faEnforced() / FF_REQUIRE_2FA is
        // a SEPARATE concern: it controls whether NON-enrolled users are
        // allowed to log in at all (handled via sealedModeDecision in
        // password-step). Mixing the two with `&&` collapsed the security
        // guarantee. Now: any user with enabled=true must present ff_2fa_ok.
        const needs2fa = await isEnrolledAndEnabled(user.id);
        if (needs2fa) {
          const cookie2fa = extractCookie(headers, INTERMEDIATE_COOKIE_2FA_OK);
          const payload = verifyIntermediateToken(cookie2fa);
          if (!payload || payload.uid !== user.id || payload.phase !== '2fa_ok') {
            await audit({
              actorUserId: user.id,
              ip,
              action: 'login_failed',
              meta: { email: user.email, reason: '2fa_required' },
            });
            await recordLogin({ userId: user.id, ip, ua, success: false });
            return null;
          }
        }

        // Success — clear counters.
        if (user.failed_attempts > 0 || user.locked_until) {
          await prisma.user.update({
            where: { id: user.id },
            data: { failed_attempts: 0, locked_until: null },
          });
        }
        await audit({
          actorUserId: user.id,
          ip,
          action: 'login',
          meta: { email: user.email, with_2fa: needs2fa },
        });
        await recordLogin({ userId: user.id, ip, ua, success: true });
        return { id: user.id, email: user.email, name: user.email };
      },
    }),
    // v0.0.35 — SSO finishing provider. Consumes a short-lived signed
    // token minted by /api/auth/saml/acs or /api/auth/oidc/callback after
    // a successful IdP assertion. The token carries { uid, email, exp, iat }
    // and is verified with NEXTAUTH_SECRET (HS256). One-shot: the
    // frontend POSTs the token to NextAuth signIn and the IdP cookie
    // is cleared on first use.
    CredentialsProvider({
      id: 'sso-finish',
      name: 'sso-finish',
      credentials: {
        token: { label: 'SSO Token', type: 'text' },
      },
      async authorize(credentials, req): Promise<NextAuthUser | null> {
        const headers = req?.headers as Record<string, string | string[] | undefined> | undefined;
        const ip = extractIp(headers);
        const ua = extractUa(headers);
        const token = credentials?.token;
        if (!token) return null;
        const { verifySsoFinishToken } = await import('./sso-finish-token');
        const payload = verifySsoFinishToken(token);
        if (!payload) {
          await audit({ ip, action: 'login_failed', meta: { reason: 'sso_token_invalid' } });
          return null;
        }
        const user = await prisma.user.findUnique({ where: { id: payload.uid } });
        if (!user) {
          await audit({ ip, action: 'login_failed', meta: { reason: 'sso_user_missing' } });
          return null;
        }
        if (user.locked_until && user.locked_until.getTime() > Date.now()) {
          await audit({
            actorUserId: user.id,
            ip,
            action: 'login_failed',
            meta: { reason: 'account_locked', via: payload.mode },
          });
          return null;
        }
        await audit({
          actorUserId: user.id,
          ip,
          action: 'login',
          meta: { email: user.email, via: payload.mode },
        });
        await recordLogin({ userId: user.id, ip, ua, success: true });
        return { id: user.id, email: user.email, name: user.email };
      },
    }),
  ],
  pages: {
    signIn: '/login',
  },
  callbacks: {
    // v0.0.26 — re-audit caught that mutating the token in the session()
    // callback may not persist (NextAuth re-decodes the JWT cookie on each
    // request; the session callback gets a fresh copy). Now: the DB
    // recheck happens in the jwt() callback (which DOES re-issue the
    // token cookie), and the session() callback is purely projection.
    async jwt({ token, user }) {
      const RECHECK_INTERVAL_SEC = 60;
      const now = Math.floor(Date.now() / 1000);
      if (user) {
        token.uid = (user as { id: string }).id;
        token.iat = now;
        (token as { last_check?: number }).last_check = now;
        (token as { role?: string }).role = 'admin'; // populated below on first recheck
      }
      // Throttled DB recheck. Closes the "fired user works 8h" gap.
      const last = (token as { last_check?: number }).last_check ?? 0;
      if (token.uid && now - last >= RECHECK_INTERVAL_SEC) {
        const u = await prisma.user
          .findUnique({
            where: { id: token.uid as string },
            select: { id: true, role: true, locked_until: true },
          })
          .catch(() => null);
        if (!u) {
          // Account deleted — invalidate the JWT.
          return { ...token, uid: undefined };
        }
        if (u.locked_until && u.locked_until.getTime() > Date.now()) {
          return { ...token, uid: undefined };
        }
        // Persist the latest role on every recheck so a downgrade
        // (superadmin → admin → operator) lands within RECHECK_INTERVAL_SEC,
        // not at JWT expiry. Re-audit HIGH #3.
        (token as { role?: string }).role = u.role;
        (token as { last_check?: number }).last_check = now;
      }
      return token;
    },
    async session({ session, token }) {
      if (!token.uid) {
        // jwt() invalidated the token (account deleted/locked).
        return { ...session, user: undefined } as typeof session;
      }
      if (session.user) {
        (session.user as { id?: string; role?: string }).id = token.uid as string;
        (session.user as { id?: string; role?: string }).role =
          (token as { role?: string }).role ?? 'admin';
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

/**
 * Extract the client IP from NextAuth's `req.headers`. NextAuth runs behind
 * nginx (install.sh configures `proxy_set_header X-Forwarded-For ...`) so the
 * real client is the first value in X-Forwarded-For.
 */
function extractIp(
  headers: Record<string, string | string[] | undefined> | undefined
): string | null {
  if (!headers) return null;
  const get = (k: string) => {
    const v = headers[k] ?? headers[k.toLowerCase()];
    if (Array.isArray(v)) return v[0];
    return v ?? null;
  };
  const xff = get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const real = get('x-real-ip');
  if (real) return real;
  return null;
}

function extractUa(
  headers: Record<string, string | string[] | undefined> | undefined
): string | null {
  if (!headers) return null;
  const v = headers['user-agent'] ?? headers['User-Agent'];
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}

/**
 * Pull a named cookie out of the `cookie` header. NextAuth's authorize()
 * does not parse cookies for us — we need them to check ff_2fa_ok when
 * 2FA is enforced.
 */
export function extractCookie(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string | null {
  if (!headers) return null;
  const raw = headers['cookie'] ?? headers['Cookie'];
  if (!raw) return null;
  const s = Array.isArray(raw) ? raw[0] : raw;
  if (!s) return null;
  for (const part of s.split(';')) {
    const [k, v] = part.split('=');
    if (k && k.trim() === name) return decodeURIComponent((v ?? '').trim());
  }
  return null;
}
