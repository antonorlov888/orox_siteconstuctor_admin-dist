import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import lockfile from 'proper-lockfile';
import { loadConfig, SLUG_RE } from '../config';

export interface RenderResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

// Spawn the renderer CLI under a per-slug lock and, on success, atomic-rename into place.
// Renderer is responsible for producing /var/www/<slug>.new/; this function performs
// the double rename: <slug> -> <slug>.prev, <slug>.new -> <slug>.
export async function renderSite(slug: string): Promise<RenderResult> {
  if (!SLUG_RE.test(slug)) throw new Error(`invalid_slug: ${slug}`);
  const cfg = loadConfig();

  // Lock per slug (file must exist — use site root). Renderer CLI also reads it.
  const lockTarget = path.join(cfg.sitesDir, slug);
  await fsp.mkdir(lockTarget, { recursive: true });
  const release = await lockfile.lock(lockTarget, { retries: { retries: 5, minTimeout: 200, maxTimeout: 1000 } });

  try {
    const result = await runRenderer(slug, cfg.rendererCli);
    if (!result.ok) return result;

    const www = path.join(cfg.wwwDir, slug);
    const wwwNew = path.join(cfg.wwwDir, slug + '.new');
    const wwwPrev = path.join(cfg.wwwDir, slug + '.prev');

    if (!fs.existsSync(wwwNew)) {
      return { ok: false, code: 1, stdout: result.stdout, stderr: result.stderr + `\nrender output missing: ${wwwNew}` };
    }

    // Swap: current -> prev (deleting any older prev), new -> current. rename(2) is atomic on same filesystem.
    await fsp.rm(wwwPrev, { recursive: true, force: true });
    if (fs.existsSync(www)) {
      await fsp.rename(www, wwwPrev);
    }
    await fsp.rename(wwwNew, www);

    return result;
  } finally {
    try { await release(); } catch {/* swallow */}
  }
}

function runRenderer(slug: string, cliPath: string): Promise<RenderResult> {
  return new Promise((resolve) => {
    const child = spawn('node', [cliPath, slug], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d) => out.push(Buffer.from(d)));
    child.stderr.on('data', (d) => err.push(Buffer.from(d)));
    child.on('error', (e) => {
      resolve({ ok: false, code: -1, stdout: Buffer.concat(out).toString('utf8'), stderr: (Buffer.concat(err).toString('utf8') + '\n' + e.message).trim() });
    });
    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        code: code ?? -1,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      });
    });
  });
}
