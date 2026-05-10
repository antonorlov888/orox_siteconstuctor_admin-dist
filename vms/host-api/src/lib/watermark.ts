// v0.0.77 — per-viewer watermark overlay for /pdf-page PNG renders.
//
// Why ImageMagick (`convert`) and not a JS library:
//   * Host VMs already have poppler-utils via bootstrap.sh; adding
//     imagemagick is a one-line apt-get and no native rebuild.
//   * `sharp`, `canvas`, `pdf-lib` all introduce native bindings (libvips,
//     cairo, prebuilds) that drag deploy size from ~80 MB to ~250 MB and
//     turn `npm ci` into a 4-minute step on a bootstrap.
//   * The watermark is a 1-line annotation; ImageMagick nails it in one
//     shell-out and is byte-identical across runs (deterministic, useful
//     for caching).
//
// Layout:
//   * `corner` mode: bottom-right, semi-transparent.
//   * `compliance` mode: same caption stamped TOP and BOTTOM on every
//     page. Harder to crop out without obvious damage.
//
// Caching:
//   * Base PNG (no watermark) lives at <id>.pages/<n>.png — site-wide.
//   * Watermarked PNG lives at <id>.pages/wm/<viewerHash>/<n>.png — keyed
//     by sha256(email|ip|mode).slice(0,16). 60-second TTL is enforced by
//     the caller (the cache dir is wiped on every render and re-emitted).
//     We do NOT serve a stale watermark across mode changes; pinning the
//     mode in the JWT (`claims.wm`) keeps the cache key stable for the
//     lifetime of a single token.

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { spawn } from 'node:child_process';

export type WatermarkMode = 'off' | 'corner' | 'compliance';

export interface WatermarkSpec {
  email: string;        // viewer identity (always set when mode != off)
  ipMasked: string;     // already-masked, e.g. "91.234.56.x"
  ts: string;           // ISO-8601, minted in handler
  mode: WatermarkMode;  // 'off' is rejected by the caller
  color?: string;       // hex like '#666666', default '#888888'
  /** v0.0.118 — operator-supplied free-form caption suffix (e.g.
   *  "CONFIDENTIAL — Case #123"). Trimmed + sanitized + capped at
   *  80 chars by sanitiseCaptionSuffix(). Empty / undefined → no
   *  suffix is appended; the caption looks identical to v0.0.117. */
  customText?: string;
}

/** Stable per-viewer cache directory key. 16 hex chars is enough to
 *  collision-resist for the (email · ip · mode) tuple while keeping path
 *  segments short. */
export function viewerHash(spec: WatermarkSpec): string {
  return crypto
    .createHash('sha256')
    .update(`${spec.email}|${spec.ipMasked}|${spec.mode}`)
    .digest('hex')
    .slice(0, 16);
}

/** v0.0.118 — clean operator-supplied custom caption text so ImageMagick
 *  doesn't barf on control characters and so the suffix doesn't push the
 *  line off the page. Strips C0 + DEL, replaces unprintables outside
 *  ASCII / Latin-1 Supplement / Cyrillic with '?', collapses whitespace,
 *  caps to 80 chars, and trims. Empty input returns ''. */
export function sanitiseCaptionSuffix(s: string | undefined): string {
  if (!s) return '';
  // Strip C0 control + DEL.
  let t = s.replace(/[\x00-\x1f\x7f]/g, '');
  // Replace anything outside printable Latin-1 Supplement + Cyrillic
  // with '?'. Keeps the rendered glyph table small + predictable.
  t = t.replace(/[^ -ÿЀ-ӿ]/g, '?');
  // Collapse whitespace.
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length > 80) t = t.slice(0, 80).trim();
  return t;
}

/** Caption rendered on every page. Kept short so it never wraps even on
 *  narrow PNG renders (we set DPI=144 in the caller). */
export function captionFor(spec: WatermarkSpec): string {
  const ts = spec.ts.replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
  const base = `${spec.email} · ${ts} · IP ${spec.ipMasked}`;
  // v0.0.118 — operator-supplied free-form suffix. Empty → caption is
  // identical to v0.0.117. Non-empty → joined with the same separator.
  const suffix = sanitiseCaptionSuffix(spec.customText);
  return suffix ? `${base} · ${suffix}` : base;
}

/** Where the watermarked PNG for a given (page, viewer) lives. Caller is
 *  responsible for creating the directory and trapping ENOENT. */
export function watermarkCachePath(siteDocsDir: string, docId: string, page: number, vh: string): string {
  return path.join(siteDocsDir, `${docId}.pages`, 'wm', vh, `${page}.png`);
}

/** Run ImageMagick `convert` with a per-page text overlay. The file at
 *  `dst` is created atomically: we render to `${dst}.partial` first, then
 *  rename, so a concurrent /pdf-page request never reads a half-written
 *  PNG.
 *
 *  Errors are bubbled with the convert exit code + first 200 chars of
 *  stderr so handlers can surface a useful 500 instead of a generic
 *  "render failed".
 */
export async function applyWatermark(
  src: string,
  dst: string,
  spec: WatermarkSpec,
): Promise<void> {
  if (spec.mode === 'off') {
    throw new Error('applyWatermark called with mode=off (caller should bypass)');
  }
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  const partial = `${dst}.partial`;

  const caption = captionFor(spec);
  const color = spec.color || '#888888';

  // Build ImageMagick args. -gravity + -annotate + -fill produce a
  // semi-transparent caption inset 24px from the chosen edges.
  //
  // For compliance mode we run two -annotate passes (NorthEast +
  // SouthEast). For corner mode, just SouthEast. Font-size 18 is
  // legible at 144 DPI on US Letter / A4 without overpowering the
  // page content.
  const args: string[] = [
    src,
    '-fill', `rgba(${hexToRgbCss(color)}, 0.55)`,
    '-pointsize', '18',
    '-gravity', 'SouthEast',
    '-annotate', '+24+24', caption,
  ];
  if (spec.mode === 'compliance') {
    args.push('-gravity', 'NorthEast', '-annotate', '+24+24', caption);
  }
  args.push(partial);

  await runConvert(args);
  await fsp.rename(partial, dst);
}

function hexToRgbCss(hex: string): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return '102, 102, 102';  // default #666
  const v = m[1];
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function runConvert(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('convert', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (err) => reject(new Error(`convert_spawn_failed: ${err.message}`)));
    proc.on('close', (code) => {
      if (code === 0) return resolve();
      reject(new Error(`convert_exit_${code}: ${stderr.slice(0, 200)}`));
    });
  });
}

/** v0.0.108 — operator-facing unmasked IP. Earlier versions truncated the
 *  last octet to 'x' (e.g. "2.131.141.x") on the assumption that a
 *  watermarked PDF leaving the host shouldn't leak the LP's exact IP.
 *  Operators pushed back: every audit / watermark surface that reaches
 *  the operator dashboard needs the full IP for incident triage; the
 *  PDF audience for these compliance docs is the LP themselves, who
 *  already knows their own IP. So this is now a sanitiser only — strips
 *  the IPv4-in-IPv6 prefix Fastify gives us — and falls back to a
 *  literal 'unknown' for missing input.
 *  Function name kept for binary compat with existing call sites
 *  (token claims, rate-limit keys, audit fields). */
export function maskIp(ip: string | undefined): string {
  if (!ip) return 'unknown';
  return ip.replace(/^::ffff:/i, '');
}

/** Whether `convert` is on PATH. Tests can set FF_WATERMARK_FORCE_OK=1 to
 *  skip the probe (useful in CI without ImageMagick). */
export async function convertAvailable(): Promise<boolean> {
  if (process.env.FF_WATERMARK_FORCE_OK === '1') return true;
  return new Promise((resolve) => {
    const proc = spawn('convert', ['-version'], { stdio: 'ignore' });
    proc.on('error', () => resolve(false));
    proc.on('close', (code) => resolve(code === 0));
  });
}

// Convenience: clean up stale per-viewer caches. Called on a 60s tick from
// the /pdf-page handler. Best-effort: any failure is logged by the caller.
export async function pruneViewerCache(rootDir: string, ttlSeconds = 60): Promise<number> {
  const now = Date.now();
  let pruned = 0;
  if (!fs.existsSync(rootDir)) return 0;
  const viewers = await fsp.readdir(rootDir);
  for (const v of viewers) {
    const dir = path.join(rootDir, v);
    try {
      const st = await fsp.stat(dir);
      if (!st.isDirectory()) continue;
      if ((now - st.mtimeMs) / 1000 > ttlSeconds) {
        await fsp.rm(dir, { recursive: true, force: true });
        pruned++;
      }
    } catch { /* ignore */ }
  }
  return pruned;
}
