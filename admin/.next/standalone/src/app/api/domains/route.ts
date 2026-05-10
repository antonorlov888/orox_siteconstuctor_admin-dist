import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUserId, clientIp } from '@/lib/session';
import { prisma } from '@/lib/db';
import { dnsPreflight } from '@/lib/dns';
import { hostClient, HostApiError } from '@/lib/host-client';
import { setHostDefaultSite, ensureHostUnitFresh } from '@/lib/host-default-site';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const ATTEMPTS_PER_DAY = 3;

const Schema = z.object({
  fqdn: z.string().regex(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/),
  slug: z.string().regex(/^[a-z0-9-]{2,50}$/),
  host_id: z.string().uuid(),
});

export async function POST(req: Request) {
  const userId = await requireUserId().catch(() => null);
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid request', details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { fqdn, slug, host_id } = parsed.data;

  const host = await prisma.hostVM.findUnique({ where: { id: host_id } });
  if (!host) return NextResponse.json({ error: 'host not found' }, { status: 404 });
  // v0.0.98 — see api/sites/route.ts: gate on bootstrap_state, not status.
  if (host.bootstrap_state !== 'ok') {
    return NextResponse.json(
      { error: `host bootstrap_state=${host.bootstrap_state}; attach later` },
      { status: 409 }
    );
  }

  // v0.0.43: refuse to attach a domain to a slug that doesn't exist on the
  // host. Pre-fix, the form took any slug string and host-api dutifully
  // emitted an nginx vhost with `root /var/www/<slug>;` → certbot still
  // succeeded but every visitor saw 404 because the document root was empty.
  // Real bug a customer hit (slug typo: "mmmm" instead of the only existing
  // site "home" → ap4.example.com pointed at a non-existent dir).
  try {
    const cfg = await hostClient.getSiteConfig(host.id, slug);
    if (!cfg) {
      return NextResponse.json(
        { error: `site "${slug}" does not exist on this host. Create it first under /sites/new, or pick a different slug.` },
        { status: 404 }
      );
    }
  } catch (err) {
    if (err instanceof HostApiError && err.status === 404) {
      return NextResponse.json(
        { error: `site "${slug}" does not exist on this host. Create it first under /sites/new, or pick a different slug.` },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { error: `could not verify site exists on host: ${(err as Error).message}` },
      { status: 502 }
    );
  }

  // Certbot rate-limit: max N attempts per day per domain.
  const existing = await prisma.domain.findUnique({ where: { fqdn } });
  if (existing) {
    const last = existing.last_attempt_at;
    const sameDay =
      last && new Date(last).toDateString() === new Date().toDateString();
    if (sameDay && existing.attempts_today >= ATTEMPTS_PER_DAY) {
      return NextResponse.json(
        {
          error: `domain ${fqdn} has already attempted ${existing.attempts_today} certbot runs today; rate-limit is ${ATTEMPTS_PER_DAY}/day`,
        },
        { status: 429 }
      );
    }
  }

  // DNS preflight — only call host-api if both resolvers agree.
  const pf = await dnsPreflight(fqdn, host.ip);
  if (!pf.ok) {
    return NextResponse.json(
      {
        error: `DNS not propagated: ${pf.reason}. Wait a few minutes and retry.`,
        preflight: pf,
      },
      { status: 409 }
    );
  }

  // Upsert a domain row, bumping attempts_today for the same UTC day.
  const now = new Date();
  const existingRow = existing;
  const sameDay =
    existingRow?.last_attempt_at &&
    new Date(existingRow.last_attempt_at).toDateString() === now.toDateString();
  const nextAttempts = sameDay ? (existingRow?.attempts_today ?? 0) + 1 : 1;

  await prisma.domain.upsert({
    where: { fqdn },
    create: {
      fqdn,
      slug,
      host_id: host.id,
      last_attempt_at: now,
      attempts_today: nextAttempts,
    },
    update: {
      slug,
      host_id: host.id,
      last_attempt_at: now,
      attempts_today: nextAttempts,
    },
  });

  try {
    // v0.0.67 — refresh the host's ff-host-api.service unit before any
    // /var/sites write. Hosts bootstrapped pre-v0.0.41 ship a unit whose
    // ProtectSystem=strict ReadWritePaths= omits /var/sites, causing EROFS
    // when host-api stages the per-domain nginx vhost. The unit-push is
    // idempotent (cmp -s skips if unchanged) and best-effort.
    await ensureHostUnitFresh(host.id);
    const res = await hostClient.attachDomain(host.id, fqdn, slug);
    // Host-api runs certbot synchronously; a 2xx response means cert issued.
    const certIssued = !!res.ok;
    await prisma.domain.update({
      where: { fqdn },
      data: { tls: certIssued },
    });

    // v0.0.62 — defensive belt for the "site at <domain>/<slug>/ but not at
    // <domain>/" report. The per-domain server block has root /var/www/<slug>
    // so <domain>/ resolves correctly when nginx routes the request to it,
    // but if any prior step skipped writing the per-site vhost, requests
    // fall through to the IP-fallback `_` default_server. Without
    // /etc/ff-host/default-site that fallback returns 503 at /, while the
    // slug-at-root catch-all still serves /<slug>/. Auto-heal fixes this on
    // the next successful update-worker run, but customers whose
    // auto-update is wedged would never get there. Backfill the pointer
    // here, if-missing, so the act of attaching a domain implicitly makes
    // <domain>/ work without depending on the auto-update loop.
    // Best-effort: a failure here must not undo the successful attach.
    try {
      await setHostDefaultSite(host.id, slug, { mode: 'if-missing' });
    } catch (defaultErr) {
      console.warn(
        `[domains] default-site backfill failed for host=${host.id} slug=${slug}: ${(defaultErr as Error).message}`,
      );
    }

    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'domain.attach',
      targetType: 'domain',
      targetId: fqdn,
      meta: { host_id, slug, cert_issued: certIssued },
    });
    return NextResponse.json({ ok: true, cert_issued: certIssued });
  } catch (err) {
    const msg =
      err instanceof HostApiError
        ? err.message
        : (err as Error).message;
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'domain.attach',
      targetType: 'domain',
      targetId: fqdn,
      meta: { host_id, slug, error: msg.slice(0, 200) },
    });
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
