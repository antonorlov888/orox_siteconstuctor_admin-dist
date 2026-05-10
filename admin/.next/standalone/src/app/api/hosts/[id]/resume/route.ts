import { requireSuperadmin } from '@/lib/grant-guard';
import { resumeBootstrap } from '@/lib/provisioner';

export const dynamic = 'force-dynamic';

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  // P1.11: bootstrap-resume is destructive (re-runs SSH provisioning,
  // can replace credentials). Superadmin only — never operators.
  const guard = await requireSuperadmin();
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;
  const { id } = await params;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        await resumeBootstrap(
          id,
          (line) => controller.enqueue(encoder.encode(line)),
          userId
        );
        controller.enqueue(encoder.encode('\n[admin] resume complete\n'));
        controller.close();
      } catch (err) {
        controller.enqueue(
          encoder.encode(`\n[admin] ERROR: ${(err as Error).message}\n`)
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
