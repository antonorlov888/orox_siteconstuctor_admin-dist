/**
 * Stage 1 poll fallback — GitHub → admin.
 *
 * Why: webhook delivery is best-effort. If GitHub delivers a release
 * webhook while the admin VM is unreachable, we never retry (GitHub's own
 * redelivery is manual). The nightly forced window also relies on this
 * script to enqueue an update even if no webhook ever arrived.
 *
 * What:
 *   - Hits https://api.github.com/repos/<owner>/<repo>/releases/latest
 *   - Reads the current tag from /var/lib/ff-admin/current-tag
 *   - If the latest tag doesn't match AND no UpdateRun is currently
 *     queued/running, enqueue one with source='poll'.
 *
 * Env:
 *   FF_POLL_INTERVAL_SECONDS  — ignored here; systemd controls the cadence.
 *                                 We still read it so systemd units can
 *                                 document a single source of truth.
 *   FF_ADMIN_STATE_DIR         — /var/lib/ff-admin
 *   GITHUB_API_REPO            — owner/repo, default antonorlov888/orox_siteconstuctor_admin-dist
 *                                 (the customer-facing dist repo where tagged
 *                                  releases live; the dev repo never publishes
 *                                  releases, so polling it returned 404 forever
 *                                  and the worker never ran — v0.0.62 fix).
 *   GITHUB_API_TOKEN           — optional PAT to avoid unauth rate limit.
 *
 * Auth: releases/latest is a public endpoint but returns 404 while the repo
 * is private or when there are zero published releases. We tolerate 404
 * silently — on a brand-new install with no releases yet there's nothing
 * to pick up.
 */

import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import { prisma } from '../src/lib/db';
import { enqueue } from '../src/lib/update-queue';

const STATE_DIR = process.env.FF_ADMIN_STATE_DIR ?? '/var/lib/ff-admin';
const CURRENT_TAG_FILE = path.join(STATE_DIR, 'current-tag');

const REPO = process.env.GITHUB_API_REPO ?? 'antonorlov888/orox_siteconstuctor_admin-dist';
const TAG_RE = /^v\d+\.\d+\.\d+$/;

async function main() {
  // 1. Load current tag; treat 'unreleased' or missing as "anything newer wins".
  const currentTag = await readCurrent();

  // 2. If a run is already queued/running, do nothing — the worker will catch
  //    up. This is how we de-dupe webhook + poll.
  const active = await prisma.updateRun.findFirst({
    where: { status: { in: ['queued', 'running'] } },
    select: { id: true, tag: true },
  });
  if (active) {
    console.log(
      `[poll-fallback] active run already present (id=${active.id} tag=${active.tag}); skipping`
    );
    return;
  }

  // 3. Fetch latest release.
  const latest = await fetchLatestReleaseTag();
  if (!latest) return;
  if (!TAG_RE.test(latest)) {
    console.warn(`[poll-fallback] latest release tag "${latest}" is not vX.Y.Z; ignoring`);
    return;
  }
  if (currentTag && currentTag === latest) {
    return; // already up to date
  }
  console.log(
    `[poll-fallback] current=${currentTag ?? 'unreleased'} latest=${latest}; enqueueing`
  );
  await enqueue({ tag: latest, source: 'poll' });
}

async function readCurrent(): Promise<string | null> {
  try {
    const raw = (await fs.readFile(CURRENT_TAG_FILE, 'utf8')).trim();
    if (!raw) return null;
    if (raw === 'unreleased') return null;
    return raw;
  } catch { return null; }
}

async function fetchLatestReleaseTag(): Promise<string | null> {
  const url = `https://api.github.com/repos/${REPO}/releases/latest`;
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'user-agent': 'ff-admin-update-poller/1',
    'x-github-api-version': '2022-11-28',
  };
  if (process.env.GITHUB_API_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_API_TOKEN}`;
  }
  let res: Response;
  try {
    res = await fetch(url, { headers, cache: 'no-store' });
  } catch (e) {
    console.warn(`[poll-fallback] fetch to ${url} failed: ${(e as Error).message}`);
    return null;
  }
  if (res.status === 404) {
    // Private repo / no releases / whatever. Not an error worth alerting on.
    return null;
  }
  if (res.status === 403) {
    console.warn(
      `[poll-fallback] 403 from GitHub API — likely rate-limited. Set GITHUB_API_TOKEN to authenticate.`
    );
    return null;
  }
  if (res.status < 200 || res.status >= 300) {
    console.warn(`[poll-fallback] unexpected status ${res.status} from ${url}`);
    return null;
  }
  let body: unknown;
  try { body = await res.json(); } catch { return null; }
  if (!body || typeof body !== 'object') return null;
  const tag = (body as { tag_name?: unknown }).tag_name;
  return typeof tag === 'string' && tag ? tag : null;
}

main()
  .catch((err) => {
    console.error('[poll-fallback] fatal', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => undefined);
  });
