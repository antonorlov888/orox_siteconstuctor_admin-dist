import { NextResponse, type NextRequest } from 'next/server';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { enqueue } from '@/lib/update-queue';
import {
  auditUpdateWebhookReceived,
  auditUpdateWebhookRejected,
} from '@/lib/audit';
import { clientIp } from '@/lib/session';

/**
 * Stage 1: GitHub webhook receiver.
 *
 *   Events accepted:
 *     - X-GitHub-Event: release         (action=published)
 *     - X-GitHub-Event: push            (ref=refs/tags/vX.Y.Z)
 *
 *   Rejected silently (200 but not enqueued):
 *     - Any other event type (pull_request, ping, etc.).
 *     - release with action != published (draft/edited/etc.).
 *     - push whose ref does not match ^refs/tags/v\d+\.\d+\.\d+$.
 *
 *   Security:
 *     - X-Hub-Signature-256 is HMAC-SHA256(body, GITHUB_WEBHOOK_SECRET).
 *       We compare via timingSafeEqual. Missing/mismatched signature -> 401
 *       and a `update.webhook_rejected` audit row.
 *     - The raw body is read ONCE via request.text() and never logged.
 *     - If GITHUB_WEBHOOK_SECRET is empty, the endpoint refuses all payloads
 *       (returns 503). This prevents a dev VM with a blank secret from
 *       accepting anonymous "please update me" POSTs.
 *
 *   Response:
 *     - 202 on accept (enqueued or de-duplicated as already queued/running)
 *     - 401 on signature failure
 *     - 400 on malformed JSON
 *     - 503 if GITHUB_WEBHOOK_SECRET is unset
 *
 * GitHub expects a fast reply. We write the queue row synchronously (a
 * single Postgres insert) and return; the runner handles the actual work.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TAG_RE = /^v\d+\.\d+\.\d+$/;
const REF_TAG_PREFIX = 'refs/tags/';

export async function POST(request: NextRequest) {
  const ip = clientIp(request);
  const secret = process.env.GITHUB_WEBHOOK_SECRET ?? '';
  if (!secret) {
    // Don't audit this one — a missing secret is a configuration bug, not
    // adversarial input. Operators need to see it in logs and fix .env.
    console.error('[github/webhook] GITHUB_WEBHOOK_SECRET not set; refusing');
    return NextResponse.json(
      { error: 'webhook_disabled', detail: 'GITHUB_WEBHOOK_SECRET is not set' },
      { status: 503 }
    );
  }

  const sigHeader = request.headers.get('x-hub-signature-256');
  const event = request.headers.get('x-github-event') ?? '';
  const body = await request.text();
  if (!sigHeader || !verifySignature(secret, body, sigHeader)) {
    await auditUpdateWebhookRejected({ ip, reason: 'signature_mismatch' });
    return NextResponse.json({ error: 'invalid_signature' }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    await auditUpdateWebhookRejected({ ip, reason: 'invalid_json' });
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  // Extract a tag, or reject silently with 202 so GitHub stops retrying.
  const tag = extractTag(event, payload);
  if (!tag) {
    // Ping / pull_request / draft release / etc. Accept but don't enqueue.
    return NextResponse.json({ accepted: false, reason: 'event_ignored' }, { status: 202 });
  }
  if (!TAG_RE.test(tag)) {
    await auditUpdateWebhookRejected({ ip, reason: 'bad_tag_format' });
    return NextResponse.json({ accepted: false, reason: 'bad_tag_format' }, { status: 202 });
  }

  await auditUpdateWebhookReceived({
    tag,
    source: event === 'release' ? 'release' : 'push',
    ip,
  });
  const { created, run } = await enqueue({ tag, source: 'webhook' });
  return NextResponse.json(
    {
      accepted: true,
      created,
      run_id: run.id,
      tag,
    },
    { status: 202 }
  );
}

/**
 * Verify GitHub's `X-Hub-Signature-256: sha256=<hex>` against HMAC-SHA256.
 * Uses `timingSafeEqual` — signatures are short and fixed-length so even a
 * tiny branch on length would be fine, but we still compare in constant time.
 */
function verifySignature(secret: string, body: string, header: string): boolean {
  if (!header.startsWith('sha256=')) return false;
  const provided = header.slice('sha256='.length).trim();
  const expected = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  // Both sides are hex of identical length (64 chars). A length mismatch here
  // would mean the client sent a malformed header — reject.
  if (provided.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Map a webhook payload to a tag. Returns null when the event isn't a
 * release/push we care about (so the caller can 202-ignore it).
 *
 *   release:   payload.action === 'published' AND payload.release.tag_name
 *   push:      payload.ref starts 'refs/tags/' AND ref suffix looks tag-ish
 *
 * Any shape mismatch is treated as "not our event" — we never throw here.
 */
function extractTag(event: string, payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  if (event === 'release') {
    if (obj.action !== 'published') return null;
    const release = obj.release as { tag_name?: unknown } | undefined;
    if (!release || typeof release.tag_name !== 'string') return null;
    return release.tag_name;
  }
  if (event === 'push') {
    if (typeof obj.ref !== 'string') return null;
    if (!obj.ref.startsWith(REF_TAG_PREFIX)) return null;
    return obj.ref.slice(REF_TAG_PREFIX.length);
  }
  return null;
}
