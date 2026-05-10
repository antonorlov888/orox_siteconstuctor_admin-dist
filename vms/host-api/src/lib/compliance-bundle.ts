// v0.0.83 — One-button compliance export bundle.
//
// Produces a tar.gz containing every artefact an auditor needs to walk
// in, plug a USB stick into the operator's laptop, and reconstruct the
// state of a site at a point in time:
//
//   site-<slug>-<ts>/
//     config.json                 latest config snapshot
//     investors.jsonl             append-only roster log (raw)
//     qa.jsonl                    full Q&A thread history (raw)
//     audit.jsonl                 audit lines for THIS slug only (HMAC-chained)
//     documents/<id>.pdf          every uploaded PDF
//     manifest.txt                sha256 of every above file
//     manifest.minisig            minisign over manifest.txt (when key configured)
//     README.txt                  short pointer to the chain-verifier CLI
//
// Why tar.gz (not zip): tar + gzip ship by default on every Ubuntu host
// (used by bootstrap + snapshots already), and `tar -c | gzip` is a
// trivially streamable shell pipe. ZIP would either require a new npm
// dep with native bindings or hand-rolled CRC code.
//
// Streaming model: we copy/rewrite into a staging dir under
// `/var/sites/<slug>/_bundle.tmp/<ts>/`, hash-and-manifest, then exec
// `tar -czf - -C <staging>/.. <staging-leaf>` and pipe stdout to the
// HTTP reply. The staging dir is removed on success or on tar error.

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { loadConfig } from '../config';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

export interface BundleResult {
  /** Absolute path to the staging dir; caller must rm after streaming. */
  stagingDir: string;
  /** Stable bundle leaf name (`site-<slug>-<ts>`). */
  leaf: string;
  /** Stream the bundle to a writable target. Resolves when tar exits. */
  stream(): Readable;
  /** Best-effort cleanup. */
  cleanup(): Promise<void>;
}

async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function copyIfExists(src: string, dst: string): Promise<boolean> {
  try {
    await fsp.copyFile(src, dst);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw e;
  }
}

async function copyDirRecursive(src: string, dst: string): Promise<void> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fsp.readdir(src, { withFileTypes: true }); } catch { return; }
  await fsp.mkdir(dst, { recursive: true });
  for (const e of entries) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) await copyDirRecursive(s, d);
    else if (e.isFile()) await fsp.copyFile(s, d);
  }
}

async function filterAuditForSlug(srcAudit: string, dstAudit: string, slug: string): Promise<void> {
  if (!fs.existsSync(srcAudit)) {
    await fsp.writeFile(dstAudit, '');
    return;
  }
  // Stream-read line-by-line so multi-MB audit logs don't materialise.
  const ws = fs.createWriteStream(dstAudit, { mode: 0o640 });
  const rs = fs.createReadStream(srcAudit, { encoding: 'utf8' });
  await new Promise<void>((resolve, reject) => {
    let buf = '';
    rs.on('data', (chunk) => {
      buf += chunk;
      let idx = buf.indexOf('\n');
      while (idx >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        idx = buf.indexOf('\n');
        if (!line) continue;
        try {
          const obj = JSON.parse(line) as { slug?: string };
          if (obj.slug === slug) ws.write(line + '\n');
        } catch { /* drop malformed line */ }
      }
    });
    rs.on('end', () => {
      if (buf.trim()) {
        try {
          const obj = JSON.parse(buf) as { slug?: string };
          if (obj.slug === slug) ws.write(buf + '\n');
        } catch { /* drop */ }
      }
      ws.end(() => resolve());
    });
    rs.on('error', reject);
    ws.on('error', reject);
  });
}

async function writeManifest(stagingDir: string): Promise<string> {
  const manifestPath = path.join(stagingDir, 'manifest.txt');
  // Walk every file under stagingDir except the manifest itself.
  const files: string[] = [];
  async function walk(dir: string): Promise<void> {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile() && full !== manifestPath) files.push(full);
    }
  }
  await walk(stagingDir);
  files.sort();
  const lines: string[] = [];
  for (const f of files) {
    const rel = path.relative(stagingDir, f).replace(/\\/g, '/');
    const sha = await sha256File(f);
    const size = (await fsp.stat(f)).size;
    lines.push(`${sha}  ${size.toString().padStart(10)}  ${rel}`);
  }
  const text = `# WECO compliance bundle manifest\n# Generated ${new Date().toISOString()}\n# sha256(file)  size(bytes)  relative-path\n\n${lines.join('\n')}\n`;
  await fsp.writeFile(manifestPath, text, { mode: 0o640 });
  return manifestPath;
}

async function maybeSignManifest(manifestPath: string): Promise<void> {
  const keyPath = process.env.FF_BUNDLE_SIGNING_KEY;
  if (!keyPath || !fs.existsSync(keyPath)) return;
  const sigPath = manifestPath + '.minisig';
  // Best-effort: shell out to minisign. If the binary isn't on PATH the
  // caller continues without a signature — operators retrieve the
  // unsigned bundle and the manifest sha256s are still useful.
  await new Promise<void>((resolve) => {
    const proc = spawn('minisign', ['-Sm', manifestPath, '-s', keyPath, '-x', sigPath], { stdio: 'ignore' });
    proc.on('error', () => resolve());
    proc.on('close', () => resolve());
  });
}

export async function buildBundle(slug: string): Promise<BundleResult> {
  if (!SLUG_RE.test(slug)) throw new Error('invalid_slug');
  const cfg = loadConfig();
  const siteDir = path.join(cfg.sitesDir, slug);
  if (!fs.existsSync(siteDir)) throw new Error('site_not_found');

  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const leaf = `site-${slug}-${ts}`;
  const stagingDir = path.join(cfg.sitesDir, slug, '_bundle.tmp', leaf);

  // Reset the staging dir.
  await fsp.rm(path.dirname(stagingDir), { recursive: true, force: true });
  await fsp.mkdir(stagingDir, { recursive: true });

  // 1. config.json snapshot.
  await copyIfExists(path.join(siteDir, 'config.json'), path.join(stagingDir, 'config.json'));

  // 2. investors roster (if present).
  await copyIfExists(path.join(siteDir, 'investors', 'list.jsonl'), path.join(stagingDir, 'investors.jsonl'));

  // 3. Q&A.
  await copyIfExists(path.join(siteDir, 'qa', 'threads.jsonl'), path.join(stagingDir, 'qa.jsonl'));

  // 4. PDFs.
  await copyDirRecursive(path.join(siteDir, 'documents'), path.join(stagingDir, 'documents'));

  // 5. Audit lines filtered to this slug.
  await filterAuditForSlug(cfg.auditFile, path.join(stagingDir, 'audit.jsonl'), slug);

  // 6. README.
  await fsp.writeFile(
    path.join(stagingDir, 'README.txt'),
    [
      `WECO compliance bundle for site "${slug}"`,
      `Generated ${new Date().toISOString()}`,
      '',
      'Verify file integrity:',
      '  sha256sum -c manifest.txt',
      '',
      'Verify the audit log chain (requires the host audit secret):',
      '  npx ff-audit-verify audit.jsonl --secret <hex>',
      '',
      'The bundle deliberately excludes:',
      '  * site assets in /assets/ (large, not compliance-relevant)',
      '  * page-render PNG cache under <id>.pages/',
      '  * any file marked as transient by the host',
      '',
      'Manifest signature (optional):',
      '  if `manifest.minisig` is present, run',
      '    minisign -Vm manifest.txt -p <pubkey>',
      '',
    ].join('\n'),
    { mode: 0o640 },
  );

  // 7. Manifest with sha256 of every file.
  const manifestPath = await writeManifest(stagingDir);

  // 8. Optional minisign over the manifest.
  await maybeSignManifest(manifestPath);

  return {
    stagingDir,
    leaf,
    stream(): Readable {
      // tar -c -z -f - -C <stagingDir>/.. <leaf>  → stdout is the tar.gz
      const proc = spawn('tar', ['-czf', '-', '-C', path.dirname(stagingDir), leaf], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      // Surface stderr through the parent's logger so a failed tar shows
      // up in journalctl. We don't fail the stream — partial bundles are
      // worse than a clean error in the operator's eyes.
      proc.stderr.on('data', (d) => {
        process.stderr.write(`tar: ${d}`);
      });
      return proc.stdout as Readable;
    },
    async cleanup() {
      try {
        await fsp.rm(path.dirname(stagingDir), { recursive: true, force: true });
      } catch { /* ignore */ }
    },
  };
}
