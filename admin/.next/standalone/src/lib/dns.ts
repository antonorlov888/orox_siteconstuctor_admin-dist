import { Resolver } from 'node:dns/promises';

/**
 * Preflight A-record resolution against 1.1.1.1 AND 8.8.8.8.
 *
 * Hard rule: we call host-api's `/domains` endpoint (which triggers certbot)
 * ONLY if both resolvers return the host's public IP in the A-record set.
 * This prevents certbot from burning its rate-limit budget on domains that
 * haven't propagated yet.
 */

export interface DnsPreflightResult {
  ok: boolean;
  expected: string;
  resolved: Record<'1.1.1.1' | '8.8.8.8', string[] | string>;
  reason?: string;
}

async function resolveA(server: string, fqdn: string): Promise<string[]> {
  const r = new Resolver();
  r.setServers([server]);
  return await r.resolve4(fqdn);
}

export async function dnsPreflight(
  fqdn: string,
  expectedIp: string
): Promise<DnsPreflightResult> {
  const resolved: DnsPreflightResult['resolved'] = {
    '1.1.1.1': 'pending',
    '8.8.8.8': 'pending',
  };
  try {
    const [cf, g] = await Promise.all([
      resolveA('1.1.1.1', fqdn).catch((e) => {
        resolved['1.1.1.1'] = `error: ${(e as Error).message}`;
        return null;
      }),
      resolveA('8.8.8.8', fqdn).catch((e) => {
        resolved['8.8.8.8'] = `error: ${(e as Error).message}`;
        return null;
      }),
    ]);
    if (cf) resolved['1.1.1.1'] = cf;
    if (g) resolved['8.8.8.8'] = g;
    const cfOk = Array.isArray(cf) && cf.includes(expectedIp);
    const gOk = Array.isArray(g) && g.includes(expectedIp);
    if (cfOk && gOk) return { ok: true, expected: expectedIp, resolved };
    return {
      ok: false,
      expected: expectedIp,
      resolved,
      reason:
        !cfOk && !gOk
          ? 'Neither 1.1.1.1 nor 8.8.8.8 return the expected A record.'
          : !cfOk
            ? '1.1.1.1 does not yet return the expected A record.'
            : '8.8.8.8 does not yet return the expected A record.',
    };
  } catch (err) {
    return {
      ok: false,
      expected: expectedIp,
      resolved,
      reason: (err as Error).message,
    };
  }
}
