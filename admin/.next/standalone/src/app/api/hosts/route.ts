import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { requireActor, requireSuperadmin } from '@/lib/grant-guard';
import { visibleHostIds, loadActor } from '@/lib/grants';
import { createHost } from '@/lib/provisioner';
import { LicenseRequiredError } from '@/lib/license';

export const dynamic = 'force-dynamic';

const CreateSchema = z.object({
  label: z.string().min(1).max(64),
  ip: z.string().min(3).max(64),
  ssh_port: z.number().int().min(1).max(65535).default(22),
  ssh_user: z.string().min(1).max(64),
  private_key: z.string().min(100), // enough to hold a minimal PEM
});

export async function GET() {
  const guard = await requireActor();
  if (!guard.ok) return guard.deny;
  // P1.11: operators only see hosts they have a grant on. visibleHostIds
  // returns null for full-access roles (no filter applied).
  const actor = await loadActor(guard.userId);
  const visible = await visibleHostIds(actor);
  const hosts = await prisma.hostVM.findMany({
    where: visible === null ? {} : { id: { in: visible } },
    orderBy: { created_at: 'desc' },
    select: {
      id: true,
      label: true,
      ip: true,
      status: true,
      bootstrap_state: true,
      renderer_version: true,
      supported_schema_versions: true,
      created_at: true,
    },
  });
  return NextResponse.json({ hosts });
}

export async function POST(req: Request) {
  // P1.11: creating a new host = superadmin only (it provisions credentials,
  // generates bearer tokens, has full SSH access). Operators with grants
  // never touch this.
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;

  const body = await req.json().catch(() => null);
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid request', details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const ip = clientIp(req);

  // Stream stdout of bootstrap back to the client as plain text.
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const { hostId } = await createHost(
          {
            label: parsed.data.label,
            ip: parsed.data.ip,
            sshPort: parsed.data.ssh_port,
            sshUser: parsed.data.ssh_user,
            privateKey: parsed.data.private_key,
            actorUserId: userId,
            ip_for_audit: ip,
          },
          (line) => controller.enqueue(encoder.encode(line))
        );
        controller.enqueue(encoder.encode(`\n[admin] host_id=${hostId}\n`));
        controller.close();
      } catch (err) {
        // Surface license failures distinctly so the UI can route them to a
        // "renew license" page instead of the generic "bootstrap failed" flow.
        const prefix = err instanceof LicenseRequiredError ? 'LICENSE' : 'ERROR';
        controller.enqueue(
          encoder.encode(`\n[admin] ${prefix}: ${(err as Error).message}\n`)
        );
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'x-content-type-options': 'nosniff',
    },
  });
}
