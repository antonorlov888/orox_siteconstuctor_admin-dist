import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clientIp } from '@/lib/session';
import { requireHostAccess } from '@/lib/grant-guard';
import { prisma } from '@/lib/db';
import { defaultSiteConfig, deploySite, DeployError } from '@/lib/deploy';
import { hostClient, HostApiError } from '@/lib/host-client';
import { setHostDefaultSite } from '@/lib/host-default-site';
import { LicenseRequiredError, requireLicenseForWrite } from '@/lib/license';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const CreateSchema = z.object({
  host_id: z.string().uuid(),
  slug: z.string().regex(/^[a-z0-9-]{2,50}$/),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid request', details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  // v0.0.26 — re-audit critical: site CREATION must be guarded too. v0.0.24
  // wired guards on every per-site sub-route (PUT/DELETE/assets/documents/...)
  // but missed this parent creation route, leaving operator role with a
  // direct bypass at the front door. Now: caller must have UserHostGrant
  // on the target host. Per-site grants alone do not authorise creating
  // a NEW site (you can only edit ones you've already been granted).
  const guard = await requireHostAccess(parsed.data.host_id);
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;
  const host = await prisma.hostVM.findUnique({
    where: { id: parsed.data.host_id },
  });
  if (!host) return NextResponse.json({ error: 'host not found' }, { status: 404 });
  // v0.0.98 — gate on bootstrap_state, not status. status='update_failed'
  // is a stuck-rollout signal, not a "host is broken" signal: the host is
  // still serving its last-known-good build and can accept new sites.
  if (host.bootstrap_state !== 'ok') {
    return NextResponse.json(
      { error: `host bootstrap_state=${host.bootstrap_state}, cannot create site` },
      { status: 409 }
    );
  }

  // v0.0.99 — license gate (#1 — site creation funnel). Match the response
  // shape used elsewhere (api/admin/users/route.ts:88-99).
  try {
    await requireLicenseForWrite();
  } catch (err) {
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    throw err;
  }

  // v0.0.7 overwrite guard. Without this, POST /api/sites with an existing
  // slug silently overwrote the site on disk (version reset to 1, content
  // wiped, only a `.prev` HTML rollback left on the host — no way back to
  // the old config.json). Since admin stores no site rows, the only way to
  // tell "existing" from "new" is to ask the host. GET /sites/:slug is
  // cheap (reads one JSON file).
  //
  // v0.0.9: also check whether the host has ANY sites at all, so we know
  // if the one we're about to create is the first — if yes, we auto-set
  // it as the host default (serve at `/`, not `/<slug>/`).
  let isFirstSiteOnHost = false;
  try {
    const existing = await hostClient.getSiteConfig(host.id, parsed.data.slug);
    if (existing) {
      return NextResponse.json(
        { error: `site "${parsed.data.slug}" already exists on this host (version ${existing.version}). Pick a different slug, or open the existing site from /sites.` },
        { status: 409 }
      );
    }
  } catch (err) {
    // 404 = genuinely new slug, proceed. Other errors = can't tell, fall
    // back to the old behaviour (which at least returns a sensible error
    // from deploySite if something's truly broken).
    if (!(err instanceof HostApiError && err.status === 404)) {
      return NextResponse.json(
        { error: `could not check existing site on host: ${(err as Error).message}` },
        { status: 502 }
      );
    }
  }
  // v0.0.55 — pre-v0.0.55 logic relied on listSites() returning 0 to
  // gate the auto-default call. If listSites errored (network blip,
  // host-api restart, slow boot) the catch silently set isFirstSiteOnHost
  // to false and the auto-default never ran — leaving the operator with
  // a site reachable only at /<slug>/, which surfaced as the recurring
  // "site at domain/home but not at domain" customer report. The fix
  // is to ALWAYS attempt the auto-default with mode='if-missing' (the
  // host-side script no-ops when /etc/ff-host/default-site is already
  // populated, so an existing operator choice is preserved).
  void isFirstSiteOnHost;

  const config = defaultSiteConfig(parsed.data.slug);
  try {
    const res = await deploySite({
      hostId: host.id,
      actorUserId: userId,
      config,
    });
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'site.create',
      targetType: 'site',
      targetId: `${host.id}/${parsed.data.slug}`,
    });
    // v0.0.55 — always attempt auto-default with idempotent if-missing
    // mode. The host-side wrapper ignores the call when default-site
    // is already set, so an existing operator choice is preserved.
    // Failure is non-fatal (site is already deployed); we surface the
    // outcome in the response so the UI can render an actionable banner.
    let autoDefault: 'set' | 'skipped' | 'failed' = 'failed';
    let autoDefaultDetail: string | undefined;
    try {
      const r = await setHostDefaultSite(host.id, parsed.data.slug, { mode: 'if-missing' });
      if (r.code === 0) {
        autoDefault = r.skipped ? 'skipped' : 'set';
        if (!r.skipped) {
          await audit({
            actorUserId: userId,
            ip: clientIp(req),
            action: 'site.set_default',
            targetType: 'site',
            targetId: `${host.id}/${parsed.data.slug}`,
            meta: { slug: parsed.data.slug, auto: true },
          });
        }
      } else {
        autoDefault = 'failed';
        autoDefaultDetail = r.stderr.slice(-300);
      }
    } catch (err) {
      autoDefault = 'failed';
      autoDefaultDetail = (err as Error).message.slice(-300);
    }
    return NextResponse.json({
      ok: true,
      version: res.version,
      default: autoDefault,
      default_detail: autoDefaultDetail,
    });
  } catch (err) {
    if (err instanceof DeployError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    // v0.0.99 — deploy.ts now also throws LicenseRequiredError as a backstop
    // even when a route-level gate is missed. Surface as 402 for shape parity.
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
