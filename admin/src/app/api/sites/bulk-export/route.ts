/**
 * v0.0.87 — bulk site export.
 *
 * Body: { selections: Array<{ host_id: string; slug: string }> }
 *
 * Resolves each selection by fetching its SiteConfig over the SSH tunnel,
 * encoding it into the existing `.orxsite` format (v0.0.15), then
 * concatenating into a single `.tar` archive. Tar output (no gzip) keeps
 * the .orxsite payload byte-equivalent to the single-site export — each
 * member can be extracted and imported as-is.
 *
 * Why tar (not zip): same reasoning as the compliance bundle in v0.0.83 —
 * tar is universally available and we already shell to it elsewhere. We
 * stream tar entries hand-rolled in pure JS (one-shot in-memory) so the
 * admin Next.js runtime doesn't need a tar binary.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { audit } from '@/lib/audit';
import { hostClient, HostApiError } from '@/lib/host-client';
import { LicenseRequiredError } from '@/lib/license';
import { currentLicenseContext, encodeOrxsite } from '@/lib/site-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface Selection { host_id: string; slug: string }
interface Body { selections?: Selection[] }

const MAX_BULK = 50;

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const selections = Array.isArray(body.selections) ? body.selections : [];
  if (selections.length === 0) {
    return NextResponse.json({ error: 'no_selections' }, { status: 400 });
  }
  if (selections.length > MAX_BULK) {
    return NextResponse.json({ error: 'too_many_selections', max: MAX_BULK }, { status: 400 });
  }

  // Validate each selection AND check operator grant for every (host, slug).
  let userId: string | null = null;
  for (const sel of selections) {
    if (!sel?.host_id || !sel?.slug) {
      return NextResponse.json({ error: 'malformed_selection' }, { status: 400 });
    }
    const guard = await requireSiteAccess(sel.host_id, sel.slug);
    if (!guard.ok) return guard.deny;
    userId = guard.userId;
  }

  // v0.0.99 — license gate (#5). currentLicenseContext now throws on missing
  // / invalid / expired (via requireLicenseForWrite); the null branch is only
  // reached when the JWT itself can't be parsed for `customer:` sub.
  let lic: Awaited<ReturnType<typeof currentLicenseContext>>;
  try {
    lic = await currentLicenseContext();
  } catch (err) {
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    throw err;
  }
  if (!lic) {
    return NextResponse.json(
      { error: 'license_jwt_malformed', detail: 'License token has no customer claim.' },
      { status: 500 },
    );
  }

  // Fetch every config (parallel, but capped at 8 to stay friendly to the
  // shared SSH tunnel pool).
  const concurrency = 8;
  const cursor = { i: 0 };
  const results: Array<{ sel: Selection; hostLabel: string; orx: Buffer } | { sel: Selection; error: string }> = [];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (true) {
      const i = cursor.i++;
      if (i >= selections.length) return;
      const sel = selections[i];
      try {
        const host = await prisma.hostVM.findUnique({ where: { id: sel.host_id } });
        if (!host) {
          results.push({ sel, error: 'host_not_found' });
          continue;
        }
        const config = await hostClient.getSiteConfig(host.id, sel.slug);
        const buf = encodeOrxsite({
          license_id: lic.license_id,
          customer_id: lic.customer_id,
          host_label: host.label,
          slug: sel.slug,
          config,
        });
        results.push({ sel, hostLabel: host.label, orx: Buffer.from(buf) });
      } catch (err) {
        results.push({
          sel,
          error: err instanceof HostApiError ? `host_${err.status}` : (err as Error).message,
        });
      }
    }
  }));

  const failures = results.filter((r): r is { sel: Selection; error: string } => 'error' in r);
  if (failures.length === selections.length) {
    return NextResponse.json({ error: 'all_failed', failures }, { status: 502 });
  }

  // Build a tar archive in-memory. tar v7 / ustar layout: 512-byte header
  // per file, file contents padded to 512-byte block boundaries, then two
  // trailing zero blocks to mark EOF. We only emit regular files.
  const ok = results.filter((r): r is { sel: Selection; hostLabel: string; orx: Buffer } => !('error' in r));
  const today = new Date().toISOString().slice(0, 10);
  const chunks: Buffer[] = [];
  for (const entry of ok) {
    const name = `${entry.hostLabel}-${entry.sel.slug}-${today}.orxsite`;
    chunks.push(makeTarHeader(name, entry.orx.length));
    chunks.push(entry.orx);
    const pad = 512 - (entry.orx.length % 512);
    if (pad < 512) chunks.push(Buffer.alloc(pad, 0));
  }
  // Two trailing zero blocks.
  chunks.push(Buffer.alloc(1024, 0));
  const tarBuf = Buffer.concat(chunks);

  await audit({
    actorUserId: userId,
    ip: clientIp(req) ?? null,
    action: 'site.bulk_export',
    targetType: 'sites',
    targetId: `${ok.length}-of-${selections.length}`,
    meta: { license_id: lic.license_id, customer_id: lic.customer_id, bytes: tarBuf.byteLength, failed: failures.length },
  });

  const filename = `sites-${ok.length}-${today}.tar`;
  return new NextResponse(new Uint8Array(tarBuf), {
    headers: {
      'Content-Type': 'application/x-tar',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      // Operator can read failed selections out of this header in the
      // browser fetch handler if they want.
      ...(failures.length ? { 'X-FF-Bulk-Failures': String(failures.length) } : {}),
    },
  });
}

/**
 * Build a 512-byte ustar header. Filename limited to 100 chars (ustar
 * v7 prefix support is overkill for our < 80-char `<host>-<slug>-<date>.orxsite`
 * pattern). Caller pads the file contents to a 512-byte block.
 */
function makeTarHeader(name: string, size: number): Buffer {
  if (name.length > 100) name = name.slice(name.length - 100);  // truncate from front; suffix carries the date
  const h = Buffer.alloc(512, 0);
  // name (100 bytes)
  h.write(name, 0, 100, 'utf8');
  // mode (8) — '0000644'
  h.write('0000644\0', 100, 8, 'ascii');
  // uid, gid (8 each) — '0000000'
  h.write('0000000\0', 108, 8, 'ascii');
  h.write('0000000\0', 116, 8, 'ascii');
  // size (12) — octal padded with leading zeros + null terminator
  h.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  // mtime (12) — current epoch in octal
  h.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136, 12, 'ascii');
  // checksum placeholder (8 spaces) — required for the checksum calc itself
  h.write('        ', 148, 8, 'ascii');
  // typeflag (1) — '0' = regular file
  h.write('0', 156, 1, 'ascii');
  // linkname (100) — empty
  // magic + version (8) — 'ustar  \0' (POSIX 1003.1)
  h.write('ustar  \0', 257, 8, 'ascii');
  // uname / gname (32 each)
  h.write('root', 265, 4, 'ascii');
  h.write('root', 297, 4, 'ascii');
  // checksum: sum of all bytes, written as 6-digit octal + null + space
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += h[i];
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return h;
}
