import { NextResponse, type NextRequest } from 'next/server';
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * v0.0.72 — operator kill switch for the auto-update timers.
 *
 *   GET  → { enabled, timer_states: { update, poll } }
 *   PUT  body: { enabled: boolean }
 *
 * The PUT path runs `systemctl enable --now` / `disable --now` against
 * both `ff-admin-update.timer` and `ff-admin-poll.timer`. With both
 * disabled, no auto-update can fire on its own — only the manual button
 * (which talks to ff-admin-poll.SERVICE, a separate unit not gated by
 * the timer) still works.
 *
 * The DB column is the source of truth. The systemctl side is a mirror
 * that keeps the actual systemd state aligned with what the operator
 * wants. update-worker.ts also reads the column and short-circuits, so
 * a stuck timer (e.g. via a misconfigured system) cannot drive updates
 * the operator has explicitly disabled.
 *
 * Superadmin only. Every change audited as `system.auto_updates.changed`.
 */

const Body = z.object({ enabled: z.boolean() });

function runSystemctl(verb: 'enable' | 'disable' | 'is-enabled', unit: string): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    const args = verb === 'is-enabled'
      ? ['-n', 'systemctl', 'is-enabled', unit]
      : ['-n', 'systemctl', `${verb}`, '--now', unit];
    const child = spawn('sudo', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const buf: Buffer[] = [];
    child.stdout.on('data', (d) => buf.push(Buffer.from(d)));
    child.stderr.on('data', (d) => buf.push(Buffer.from(d)));
    child.on('error', () => resolve({ ok: false, out: 'spawn error' }));
    child.on('close', (code) => resolve({ ok: code === 0, out: Buffer.concat(buf).toString('utf8').trim() }));
  });
}

export async function GET() {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try { await requireSuperadmin(uid); }
  catch (err) {
    if (err instanceof ForbiddenError) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    throw err;
  }
  const row = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const enabled = row?.auto_updates_enabled ?? true;
  const [u, p] = await Promise.all([
    runSystemctl('is-enabled', 'ff-admin-update.timer'),
    runSystemctl('is-enabled', 'ff-admin-poll.timer'),
  ]);
  return NextResponse.json({
    enabled,
    timer_states: {
      update: u.out, // 'enabled' | 'disabled' | 'static' | etc.
      poll: p.out,
    },
  });
}

export async function PUT(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try { await requireSuperadmin(uid); }
  catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: 'forbidden', detail: 'Only superadmins can flip auto-update.' }, { status: 403 });
    }
    throw err;
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_body', issues: parsed.error.issues }, { status: 400 });
  }
  const { enabled } = parsed.data;
  const ip = clientIp(req) ?? null;

  const verb: 'enable' | 'disable' = enabled ? 'enable' : 'disable';
  const [u, p] = await Promise.all([
    runSystemctl(verb, 'ff-admin-update.timer'),
    runSystemctl(verb, 'ff-admin-poll.timer'),
  ]);
  // Persist the operator intent regardless of systemctl outcome — a
  // failed systemctl call is a transient ops issue (sudoers drift,
  // missing unit), but the operator's intent should still take effect
  // in the worker's defence-in-depth check.
  const before = await prisma.appSettings.findUnique({ where: { id: 1 } });
  await prisma.appSettings.upsert({
    where: { id: 1 },
    create: { id: 1, auto_updates_enabled: enabled },
    update: { auto_updates_enabled: enabled },
  });

  await audit({
    actorUserId: uid,
    ip,
    action: 'system.auto_updates.changed',
    targetType: 'AppSettings',
    targetId: '1',
    meta: {
      from: before?.auto_updates_enabled ?? null,
      to: enabled,
      systemctl_update_ok: u.ok,
      systemctl_poll_ok: p.ok,
    },
  });

  if (!u.ok || !p.ok) {
    return NextResponse.json(
      {
        ok: true,
        enabled,
        warning: 'systemctl mirror failed — DB intent is set, but the timers may still be in their previous state. Re-run install.sh --upgrade-tls to repair sudoers / units.',
        update_unit: u.out,
        poll_unit: p.out,
      },
      { status: 200 },
    );
  }
  return NextResponse.json({ ok: true, enabled });
}
