// v0.0.86 — point-in-time host stats: disk usage of /var/sites, free RAM,
// 1-min loadavg, kernel uptime. The admin dashboard polls this on host
// page load; heartbeat (separate codepath) snapshots it daily.
//
// We use Node built-ins only:
//   * fs.statfs      → block-device usage for /var/sites mount
//   * os.totalmem    → physical RAM
//   * os.freemem     → free RAM (kernel free + buffers/cache from /proc on Linux)
//   * os.loadavg     → 1/5/15-minute loadavg
//   * os.uptime      → seconds since boot
//
// fs.statfs landed in Node 19.6; CLAUDE.md pins Node 20+ so we can rely on it.

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import { loadConfig } from '../config';

export interface HostStats {
  ts: string;
  /** Filesystem hosting /var/sites. Bytes. */
  sites_disk: { total: number; free: number; used: number; pct_used: number };
  /** Physical RAM. Bytes. */
  ram: { total: number; free: number; used: number; pct_used: number };
  /** OS load avg over [1, 5, 15] minutes. */
  loadavg: [number, number, number];
  /** Seconds since boot. */
  uptime_seconds: number;
  /** Logical CPU core count, for normalising loadavg. */
  cpus: number;
}

interface StatfsResult {
  blocks: bigint;
  bfree: bigint;
  bavail: bigint;
  bsize: bigint;
}

async function statfsSafe(path: string): Promise<StatfsResult | null> {
  try {
    // statfs in Node returns bigint when bigint:true; we don't use that for
    // back-compat. The numbers fit comfortably in 53-bit safe integers for
    // any sane FS up to ~9 PiB.
    const r = await fsp.statfs(path);
    return {
      blocks: BigInt(r.blocks),
      bfree: BigInt(r.bfree),
      bavail: BigInt(r.bavail),
      bsize: BigInt(r.bsize),
    };
  } catch {
    return null;
  }
}

export async function collectHostStats(): Promise<HostStats> {
  const cfg = loadConfig();
  const ts = new Date().toISOString();
  const cpus = os.cpus().length;
  const totalRam = os.totalmem();
  const freeRam = os.freemem();

  // Disk for /var/sites. Falls back to the parent if the dir doesn't exist.
  const probe = fs.existsSync(cfg.sitesDir) ? cfg.sitesDir : '/';
  const fsr = await statfsSafe(probe);
  const sitesDisk = fsr ? {
    total: Number(fsr.blocks * fsr.bsize),
    free: Number(fsr.bavail * fsr.bsize),
    used: Number((fsr.blocks - fsr.bfree) * fsr.bsize),
    pct_used: Number(fsr.blocks) === 0 ? 0 : Math.round(Number((fsr.blocks - fsr.bfree)) / Number(fsr.blocks) * 1000) / 10,
  } : { total: 0, free: 0, used: 0, pct_used: 0 };

  return {
    ts,
    sites_disk: sitesDisk,
    ram: {
      total: totalRam,
      free: freeRam,
      used: totalRam - freeRam,
      pct_used: totalRam === 0 ? 0 : Math.round((totalRam - freeRam) / totalRam * 1000) / 10,
    },
    loadavg: os.loadavg() as [number, number, number],
    uptime_seconds: Math.floor(os.uptime()),
    cpus,
  };
}
