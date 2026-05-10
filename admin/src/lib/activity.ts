import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/**
 * Stage 1: last-activity marker for the auto-update idle gate.
 *
 * The update worker treats `/var/lib/ff-admin/last-activity` as "someone
 * was using the admin panel". It refuses to run an update when the mtime
 * is newer than 15 minutes ago (unless running in the nightly forced
 * window). NextAuth is configured for JWT sessions with no DB table, so
 * we can't query "active sessions" — instead we touch this file on each
 * authenticated server-rendered page load.
 *
 * Called from the (dashboard) layout, which is the common parent of every
 * logged-in page. Skipping it in API routes is intentional: a burst of
 * background fetches shouldn't prolong the idle gate the way a human
 * clicking around should.
 *
 * Characteristics:
 *   - In-memory 10s debounce keeps writes cheap even on page-spammers.
 *   - Fire-and-forget: errors are swallowed, never delay a render.
 *   - Writes happen from the Node runtime (RSC), so `fs` is available.
 */

const STATE_DIR = process.env.FF_ADMIN_STATE_DIR ?? '/var/lib/ff-admin';
const ACTIVITY_FILE = path.join(STATE_DIR, 'last-activity');
const DEBOUNCE_MS = 10_000;
let lastTouchedAt = 0;

/** Touch /var/lib/ff-admin/last-activity. Always resolves; never throws. */
export function touchActivity(): void {
  const now = Date.now();
  if (now - lastTouchedAt < DEBOUNCE_MS) return;
  lastTouchedAt = now;
  const d = new Date(now);
  // Try utimes first (fast, no content write). Fall back to writeFile when
  // the file doesn't exist yet (first touch on a fresh install).
  fs.utimes(ACTIVITY_FILE, d, d).catch(() => {
    fs.mkdir(STATE_DIR, { recursive: true })
      .catch(() => undefined)
      .then(() => fs.writeFile(ACTIVITY_FILE, '', 'utf8'))
      .catch(() => undefined);
  });
}
