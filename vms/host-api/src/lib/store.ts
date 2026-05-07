import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig, SLUG_RE } from '../config';
import type { SiteConfig } from '../types/blocks';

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

export async function deleteSite(slug: string): Promise<void> {
  const root = siteRoot(slug);
  const cfg = loadConfig();
  const www = path.join(cfg.wwwDir, slug);
  const wwwNew = path.join(cfg.wwwDir, slug + '.new');
  const wwwPrev = path.join(cfg.wwwDir, slug + '.prev');
  await Promise.all([
    fsp.rm(root, { recursive: true, force: true }),
    fsp.rm(www, { recursive: true, force: true }),
    fsp.rm(wwwNew, { recursive: true, force: true }),
    fsp.rm(wwwPrev, { recursive: true, force: true }),
  ]);
  // Best-effort removal of nginx config — ignore failures; nginx reload is orchestrator's call.
  try {
    fs.unlinkSync(path.join(cfg.nginxSitesDir, `${slug}.conf`));
  } catch {/* ignore */}
}
