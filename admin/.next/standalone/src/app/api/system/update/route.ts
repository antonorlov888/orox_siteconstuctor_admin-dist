import { NextResponse, type NextRequest } from 'next/server';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { requireUserId, clientIp } from '@/lib/session';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';
import { LicenseRequiredError, requireLicenseForWrite } from '@/lib/license';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RELEASE_TAG_FILE = '/etc/ff-admin/release-tag';
const DIST_REPO = 'antonorlov888/orox_siteconstuctor_admin-dist';

/**
 * v0.0.58 — GET /api/system/update
 *
 * Returns:
 *   current_tag    — what's installed (from /etc/ff-admin/release-tag)
 *   latest_tag     — latest published release on the dist repo
 *   update_available — true when latest > current
 *   poll_interval_seconds — what the timer is polling at
 *
 * No side effects. Superadmin gate just to keep the public read surface
 * minimal.
 */
export async function GET() {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    throw err;
  }

  let currentTag: string | null = null;
  try {
    if (fs.existsSync(RELEASE_TAG_FILE)) {
      currentTag = fs.readFileSync(RELEASE_TAG_FILE, 'utf8').trim() || null;
    }
  } catch {
    // ignore
  }

  let latestTag: string | null = null;
  let fetchError: string | null = null;
  try {
    // Mirror update-poll-fallback.ts: dist repo is private, so an unauth call
    // returns 404 and the UI shows "couldn't reach GitHub". GH_TOKEN /
    // GITHUB_API_TOKEN reuse the same PAT that install.sh used to clone.
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'ff-admin-update-ui/1',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const ghToken = process.env.GITHUB_API_TOKEN || process.env.GH_TOKEN || '';
    if (ghToken) headers.Authorization = `Bearer ${ghToken}`;
    const res = await fetch(`https://api.github.com/repos/${DIST_REPO}/releases/latest`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const j = (await res.json()) as { tag_name?: string };
      latestTag = j.tag_name ?? null;
    } else if (res.status === 404 && !ghToken) {
      fetchError = 'GitHub 404 — set GITHUB_API_TOKEN in /opt/ff-admin/admin/.env (the dist repo is private).';
    } else {
      fetchError = `GitHub ${res.status}`;
    }
  } catch (err) {
    fetchError = (err as Error).message;
  }

  const updateAvailable =
    !!currentTag && !!latestTag && compareTag(latestTag, currentTag) > 0;

  // v0.0.72 — surface the latest UpdateRun row when the dashboard is open.
  // The UI uses this to render a phase progress card during a running
  // install and to show the post-mortem (succeeded / failed / rolled_back)
  // on the next page load.
  const latestRun = await (async () => {
    try {
      const { prisma } = await import('@/lib/db');
      const row = await prisma.updateRun.findFirst({
        orderBy: { created_at: 'desc' },
        select: {
          id: true,
          tag: true,
          source: true,
          status: true,
          started_at: true,
          finished_at: true,
          error: true,
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        tag: row.tag,
        source: row.source,
        status: row.status,
        started_at: row.started_at?.toISOString() ?? null,
        finished_at: row.finished_at?.toISOString() ?? null,
        error: row.error,
      };
    } catch {
      return null;
    }
  })();

  // v0.0.125 — surface watchdog flag files. update-runner.sh runs the
  // watchdog every minute; if anything is wedged it drops a flag file at
  // /var/lib/ff-admin/watchdog-flags/. The UI reads them here so the
  // operator sees "GitHub token rotation needed" without having to ssh.
  const watchdogFlags: { name: string; detail: string; mtime: string }[] = [];
  try {
    const flagDir =
      process.env.FF_ADMIN_STATE_DIR
        ? `${process.env.FF_ADMIN_STATE_DIR}/watchdog-flags`
        : '/var/lib/ff-admin/watchdog-flags';
    if (fs.existsSync(flagDir)) {
      for (const name of fs.readdirSync(flagDir)) {
        if (name === 'release_tag_drift_healed') continue; // consumed by runner
        try {
          const p = `${flagDir}/${name}`;
          const st = fs.statSync(p);
          const detail = fs.readFileSync(p, 'utf8').trim().slice(0, 240);
          watchdogFlags.push({
            name,
            detail,
            mtime: st.mtime.toISOString(),
          });
        } catch {
          /* ignore unreadable flag */
        }
      }
    }
  } catch {
    /* no flag dir yet */
  }

  return NextResponse.json({
    current_tag: currentTag,
    latest_tag: latestTag,
    update_available: updateAvailable,
    poll_interval_seconds: Number(process.env.FF_POLL_INTERVAL_SECONDS ?? 60),
    fetch_error: fetchError,
    active_run: latestRun,
    watchdog_flags: watchdogFlags,
  });
}

/**
 * v0.0.58 — POST /api/system/update
 *
 * Triggers the existing `ff-admin-update.service` systemd unit (the same
 * one ff-admin-update.timer fires every FF_POLL_INTERVAL_SECONDS). The
 * service itself runs `update-runner.sh`, which runs `update-worker.js`
 * (release rollout) and then `auto-heal-defaults.js` (host default-site
 * backfill). All of that is already battle-tested by the timer path —
 * we're just letting an operator initiate it on demand.
 *
 * The unit is `Type=oneshot` so `systemctl start` returns when it
 * finishes. We capture the unit's status afterwards for the response.
 *
 * Superadmin only. Audited as `system.update_triggered`.
 */
export async function POST(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can trigger updates.' },
        { status: 403 },
      );
    }
    throw err;
  }

  // v0.0.99 — license gate (#7). "Run update now" is a paid write — an
  // expired-license customer should fix the license first via /system/license,
  // then come back. /api/system/license/* is intentionally not gated so the
  // recovery path stays open.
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

  const ip = clientIp(req) ?? null;

  await audit({
    actorUserId: uid,
    ip,
    action: 'system.update_triggered',
    targetType: 'System',
  });

  // v0.0.67 — target ff-admin-poll.service, not ff-admin-update.service.
  // The poll unit (a) calls update-poll-fallback.js which enqueues an
  // UpdateRun if releases/latest is newer than current-tag, then (b) drives
  // update-runner.sh with FF_FORCE_WINDOW=1 so the idle gate is bypassed.
  //
  // v0.0.71 — `systemctl start --no-block`. The unit is Type=oneshot so a
  // blocking start would wait for the entire update (npm ci + next build +
  // restart, ~2 minutes) before the systemctl call returns. Worse: that
  // call is a CHILD of the running ff-admin process, which the worker
  // restarts mid-flow — the spawn gets SIGTERM, code=null, ok=false, and
  // the route returns a misleading "systemctl_failed" error to a browser
  // whose connection has already been reset by the restart. With
  // --no-block, systemctl returns as soon as the job is queued and the
  // browser gets a clean 200 within milliseconds.
  const result = await new Promise<{ ok: boolean; code: number; out: string; err: string }>((resolve) => {
    const child = spawn(
      'sudo',
      ['-n', 'systemctl', 'start', '--no-block', 'ff-admin-poll.service'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d) => out.push(Buffer.from(d)));
    child.stderr.on('data', (d) => err.push(Buffer.from(d)));
    child.on('error', (e) =>
      resolve({ ok: false, code: -1, out: '', err: e.message }),
    );
    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        code: code ?? -1,
        out: Buffer.concat(out).toString('utf8'),
        err: Buffer.concat(err).toString('utf8'),
      });
    });
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: 'systemctl_failed',
        code: result.code,
        stderr: result.err.slice(-500),
        detail:
          'Could not start ff-admin-poll.service. Check the sudoers rule in /etc/sudoers.d/ff-admin and the unit at /etc/systemd/system/ff-admin-poll.service.',
      },
      { status: 500 },
    );
  }

  // v0.0.71 — with --no-block we return immediately; the unit hasn't run
  // yet so the release-tag file still reads the OLD tag. Don't bother
  // reading it — the client will poll GET /api/system/update after the
  // ~2-minute update window and see the new tag once update-worker has
  // written it.
  const newTag: string | null = null;

  return NextResponse.json({
    ok: true,
    new_tag: newTag,
    message:
      'Update job triggered. ff-admin will restart in a few seconds; reload the page after that to see the new release tag.',
  });
}

// Compare semantic-ish tags like vX.Y.Z. Returns positive if a > b.
function compareTag(a: string, b: string): number {
  const ax = a.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const bx = b.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(ax.length, bx.length); i++) {
    const av = ax[i] ?? 0;
    const bv = bx[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}
