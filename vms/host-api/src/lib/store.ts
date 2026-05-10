import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig, SLUG_RE } from '../config';
import type { SiteConfig } from '../types/blocks';
import { nginxReload, removeSiteConf } from './nginx';

export function siteRoot(slug: string): string {
  if (!SLUG_RE.test(slug)) throw new Error(`invalid_slug: ${slug}`);
  return path.join(loadConfig().sitesDir, slug);
}
export function siteConfigPath(slug: string): string {
  return path.join(siteRoot(slug), 'config.json');
}
export function siteAssetsDir(slug: string): string {
  return path.join(siteRoot(slug), 'assets');
}
export function siteDocumentsDir(slug: string): string {
  return path.join(siteRoot(slug), 'documents');
}

export async function ensureSiteDirs(slug: string): Promise<void> {
  const root = siteRoot(slug);
  await fsp.mkdir(root, { recursive: true });
  await fsp.mkdir(siteAssetsDir(slug), { recursive: true });
  await fsp.mkdir(siteDocumentsDir(slug), { recursive: true });
}

export async function listSites(): Promise<string[]> {
  const dir = loadConfig().sitesDir;
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory() && SLUG_RE.test(e.name))
      .map((e) => e.name)
      .sort();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}

export async function readSiteConfig(slug: string): Promise<SiteConfig | null> {
  try {
    const raw = await fsp.readFile(siteConfigPath(slug), 'utf8');
    return JSON.parse(raw) as SiteConfig;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

export async function writeSiteConfigAtomic(slug: string, config: SiteConfig): Promise<void> {
  await ensureSiteDirs(slug);
  const target = siteConfigPath(slug);
  const tmp = target + '.tmp';
  const data = JSON.stringify(config, null, 2) + '\n';
  await fsp.writeFile(tmp, data, { mode: 0o640 });
  await fsp.rename(tmp, target);
}

export interface SiteDeleteReport {
  bytes_freed: number;
  removed: { sites: boolean; www: boolean; www_new: boolean; www_prev: boolean; nginx_conf: boolean };
  nginx_reloaded: boolean;
}

async function dirSize(p: string): Promise<number> {
  // sum of file sizes under p; missing dir returns 0. Symlinks are not followed.
  let total = 0;
  let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
  try {
    entries = await fsp.readdir(p, { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw e;
  }
  for (const ent of entries) {
    const child = path.join(p, ent.name);
    if (ent.isDirectory()) {
      total += await dirSize(child);
    } else if (ent.isFile()) {
      try {
        const st = await fsp.lstat(child);
        total += st.size;
      } catch {/* ignore */}
    }
  }
  return total;
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fsp.stat(p);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw e;
  }
}

export async function deleteSite(slug: string): Promise<SiteDeleteReport> {
  const root = siteRoot(slug);
  const cfg = loadConfig();
  const www = path.join(cfg.wwwDir, slug);
  const wwwNew = path.join(cfg.wwwDir, slug + '.new');
  const wwwPrev = path.join(cfg.wwwDir, slug + '.prev');

  const [siteBytes, wwwBytes, wwwNewBytes, wwwPrevBytes] = await Promise.all([
    dirSize(root),
    dirSize(www),
    dirSize(wwwNew),
    dirSize(wwwPrev),
  ]);
  const [siteExisted, wwwExisted, wwwNewExisted, wwwPrevExisted] = await Promise.all([
    pathExists(root), pathExists(www), pathExists(wwwNew), pathExists(wwwPrev),
  ]);

  await Promise.all([
    fsp.rm(root, { recursive: true, force: true }),
    fsp.rm(www, { recursive: true, force: true }),
    fsp.rm(wwwNew, { recursive: true, force: true }),
    fsp.rm(wwwPrev, { recursive: true, force: true }),
  ]);

  // v0.0.74 — proper nginx cleanup. Old code unlinked the wrong path
  // (`<slug>.conf`); the actual file is `<slug>.ff.conf` (vms/host-api/src/lib/nginx.ts:21).
  // Use the same removeSiteConf() helper as detachDomain() so sudoers + path
  // stay consistent. Reload nginx so the now-orphaned upstream stops being
  // probed.
  let nginxConfRemoved = false;
  let nginxReloaded = false;
  try {
    const confPath = path.join(cfg.nginxSitesDir, `${slug}.ff.conf`);
    const confExisted = await pathExists(confPath);
    await removeSiteConf(slug);
    if (confExisted) {
      nginxConfRemoved = !(await pathExists(confPath));
    }
    if (nginxConfRemoved) {
      const r = await nginxReload();
      nginxReloaded = r.ok;
    }
  } catch {/* ignore — best-effort */}

  return {
    bytes_freed: siteBytes + wwwBytes + wwwNewBytes + wwwPrevBytes,
    removed: {
      sites: siteExisted,
      www: wwwExisted,
      www_new: wwwNewExisted,
      www_prev: wwwPrevExisted,
      nginx_conf: nginxConfRemoved,
    },
    nginx_reloaded: nginxReloaded,
  };
}
