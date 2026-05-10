/**
 * Auto-update watchdog. v0.0.125+.
 *
 * Runs every 60s alongside the update worker, BEFORE the worker proper
 * (see admin/scripts/update-runner.sh). Heals failure modes that have
 * shipped to customers in the past — each one wedged the auto-update
 * loop until an operator SSH'd in and manually fixed it.
 *
 * Checks (idempotent on healthy systems — heal=0 means no-op):
 *
 *   1. stuck_running: an UpdateRun row with status='running' for more than
 *      WATCHDOG_STUCK_MIN minutes (default 15). Caused by a worker crash
 *      mid-flow (e.g. the v0.0.123 missing-prisma-client crash). Without
 *      heal, every subsequent timer tick skips because of the active row.
 *      Fix: flip to 'failed' with watchdog provenance in error.
 *
 *   2. release_tag_drift: /var/lib/ff-admin/current-tag (the canonical
 *      "this admin is on tag X") disagrees with RELEASE_TAG in .env (which
 *      is what shows up as `x-build-tag` to clients + dashboards). Caused
 *      by an old (pre-v0.0.115) worker upgrading PAST the patch_release_tag
 *      step. Fix: rewrite RELEASE_TAG=<current-tag> in .env. The runner
 *      then triggers an ff-admin restart on the next worker pass.
 *
 *   3. github_token_invalid: GITHUB_API_TOKEN in .env returns 401/403 from
 *      api.github.com/repos/${DIST_REPO}/releases/latest. Without a working
 *      token, the poll-fallback can't see new releases (private dist repo
 *      returns 404 to anonymous calls). Fix: drop a flag file at
 *      /var/lib/ff-admin/watchdog-flags/github_token_invalid that the
 *      /system/updates UI can surface, plus a journald warning.
 *
 * Exit code: always 0 unless something the watchdog itself depends on
 * (Prisma connect, fs writes) failed. The watchdog never blocks the
 * worker from running — its only job is to unblock states the worker
 * can't unblock by itself.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { prisma } from '../src/lib/db';

const STATE_DIR = process.env.FF_ADMIN_STATE_DIR ?? '/var/lib/ff-admin';
const APP_DIR = process.env.FF_ADMIN_APP_DIR ?? '/opt/ff-admin/admin';
const FLAG_DIR = path.join(STATE_DIR, 'watchdog-flags');
const STUCK_MIN = Number(process.env.WATCHDOG_STUCK_MIN ?? '15');
const DIST_REPO =
  process.env.GITHUB_API_REPO ?? 'antonorlov888/orox_siteconstuctor_admin-dist';

interface Heal {
  check: string;
  healed: boolean;
  detail?: string;
}

async function healStuckRunning(): Promise<Heal> {
  const cutoff = new Date(Date.now() - STUCK_MIN * 60_000);
  const rows = await prisma.updateRun.findMany({
    where: {
      status: 'running',
      started_at: { lt: cutoff },
    },
    select: { id: true, tag: true, started_at: true },
  });
  if (rows.length === 0) {
    return { check: 'stuck_running', healed: false };
  }
  for (const r of rows) {
    await prisma.updateRun.update({
      where: { id: r.id },
      data: {
        status: 'failed',
        finished_at: new Date(),
        error: `watchdog: stuck in 'running' > ${STUCK_MIN}min (started_at=${r.started_at?.toISOString()})`,
      },
    });
  }
  return {
    check: 'stuck_running',
    healed: true,
    detail: `flipped ${rows.length} row(s): ${rows.map((r) => `${r.id}(${r.tag})`).join(', ')}`,
  };
}

function readEnvLine(envText: string, key: string): string | null {
  const re = new RegExp(`^${key}=(.*)$`, 'm');
  const m = envText.match(re);
  if (!m) return null;
  let v = m[1].trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1);
  }
  return v;
}

async function healReleaseTagDrift(): Promise<Heal> {
  const tagFile = path.join(STATE_DIR, 'current-tag');
  let canonical: string;
  try {
    canonical = fs.readFileSync(tagFile, 'utf8').trim();
  } catch {
    return { check: 'release_tag_drift', healed: false, detail: 'no current-tag file' };
  }
  if (!canonical || canonical === 'unreleased') {
    return { check: 'release_tag_drift', healed: false, detail: 'current-tag empty or sentinel' };
  }
  const envPath = path.join(APP_DIR, '.env');
  let envText: string;
  try {
    envText = fs.readFileSync(envPath, 'utf8');
  } catch {
    return { check: 'release_tag_drift', healed: false, detail: 'no .env file' };
  }
  const baked = readEnvLine(envText, 'RELEASE_TAG');
  if (baked === canonical) {
    return { check: 'release_tag_drift', healed: false };
  }
  let next: string;
  if (baked === null) {
    next = envText.replace(/\n?$/, `\nRELEASE_TAG=${canonical}\n`);
  } else {
    next = envText.replace(
      /^RELEASE_TAG=.*$/m,
      `RELEASE_TAG=${canonical}`,
    );
  }
  fs.writeFileSync(envPath, next, { mode: 0o600 });
  fs.writeFileSync(path.join(FLAG_DIR, 'release_tag_drift_healed'), `${new Date().toISOString()} baked=${baked} canonical=${canonical}\n`);
  return {
    check: 'release_tag_drift',
    healed: true,
    detail: `RELEASE_TAG ${baked ?? '<unset>'} -> ${canonical} (admin restart needed)`,
  };
}

async function healGithubTokenHealth(): Promise<Heal> {
  const tok = process.env.GITHUB_API_TOKEN || process.env.GH_TOKEN || '';
  const flagPath = path.join(FLAG_DIR, 'github_token_invalid');
  if (!tok) {
    fs.writeFileSync(flagPath, `${new Date().toISOString()} no token configured\n`);
    return { check: 'github_token_invalid', healed: false, detail: 'no token in env' };
  }
  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${DIST_REPO}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ff-admin-watchdog/1',
        'X-GitHub-Api-Version': '2022-11-28',
        Authorization: `Bearer ${tok}`,
      },
      signal: AbortSignal.timeout(8_000),
    });
  } catch (err) {
    return {
      check: 'github_token_invalid',
      healed: false,
      detail: `network: ${(err as Error).message}`,
    };
  }
  if (res.ok) {
    if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath);
    return { check: 'github_token_invalid', healed: false };
  }
  fs.writeFileSync(
    flagPath,
    `${new Date().toISOString()} GitHub returned HTTP ${res.status} for ${DIST_REPO}\n`,
  );
  return {
    check: 'github_token_invalid',
    healed: false,
    detail: `GitHub HTTP ${res.status} — token rotation needed`,
  };
}

async function main() {
  fs.mkdirSync(FLAG_DIR, { recursive: true, mode: 0o755 });

  const results: Heal[] = [];
  for (const fn of [healStuckRunning, healReleaseTagDrift, healGithubTokenHealth]) {
    try {
      results.push(await fn());
    } catch (err) {
      results.push({
        check: fn.name,
        healed: false,
        detail: `error: ${(err as Error).message}`,
      });
    }
  }

  const interesting = results.filter((r) => r.healed || r.detail);
  if (interesting.length > 0) {
    for (const r of interesting) {
      const verb = r.healed ? 'HEALED' : 'note';
      console.log(`[watchdog] ${verb} ${r.check}${r.detail ? ` — ${r.detail}` : ''}`);
    }
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(`[watchdog] fatal: ${(err as Error).message}`);
  try {
    await prisma.$disconnect();
  } catch {
    /* ignore */
  }
  process.exit(0); // never block the worker
});
