// v0.0.85 — fail2ban surface for the admin UI.
//
// `fail2ban-client status <jail>` prints something like:
//
//   Status for the jail: sshd
//   |- Filter
//   |  |- Currently failed:	0
//   |  |- Total failed:	33
//   |  `- File list:	/var/log/auth.log
//   `- Actions
//      |- Currently banned:	2
//      |- Total banned:	33
//      `- Banned IP list:	1.2.3.4 5.6.7.8
//
// We parse the "Banned IP list:" line and surface it. The bootstrap-installed
// jails are sshd + nginx-http-auth + (optionally) recidive. Unknown jails
// just return zero rows.
//
// Sudoers contract (added in bootstrap.sh): ff-host can run
//   /usr/bin/fail2ban-client status <known-jail>
//   /usr/bin/fail2ban-client set <known-jail> banip <ip>
//   /usr/bin/fail2ban-client set <known-jail> unbanip <ip>
// without a password. Unknown jails are filtered out before the spawn so
// a malicious admin can't smuggle arbitrary fail2ban subcommands.
//
// v0.0.117 — KNOWN_JAILS now matches the jails actually installed on
// the host (vms/fail2ban/jail.d/ff-host.conf): sshd + ff-host-public
// + ff-host-docs. Pre-fix the lib referenced 'nginx-http-auth' and
// 'recidive' which the bootstrap never installed; the admin UI's
// ban-by-IP button silently failed because every spawn returned
// non-zero ("Sorry but the jail … does not exist").

import { spawn } from 'node:child_process';

const KNOWN_JAILS = ['sshd', 'ff-host-public', 'ff-host-docs'] as const;
export type Jail = typeof KNOWN_JAILS[number];

export interface BannedRow {
  ip: string;
  jail: Jail;
}

const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$|^[A-Fa-f0-9:]+$/;

function isValidJail(jail: string): jail is Jail {
  return (KNOWN_JAILS as readonly string[]).includes(jail);
}
function isValidIp(ip: string): boolean {
  return IP_RE.test(ip) && ip.length <= 45;
}

interface SpawnResult { stdout: string; stderr: string; code: number }
function run(cmd: string, args: string[]): Promise<SpawnResult> {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (e) => resolve({ stdout: '', stderr: String(e), code: -1 }));
    proc.on('close', (code) => resolve({ stdout, stderr, code: code ?? -1 }));
  });
}

function parseBannedIps(output: string): string[] {
  const m = /Banned IP list:\s+([^\n]*)/.exec(output);
  if (!m) return [];
  return m[1].split(/\s+/).map((s) => s.trim()).filter((s) => s.length > 0 && isValidIp(s));
}

function parseInt0(re: RegExp, output: string): number {
  const m = re.exec(output);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Returns a flat list of currently banned IPs across every known jail. */
export async function listBanned(): Promise<BannedRow[]> {
  const out: BannedRow[] = [];
  for (const jail of KNOWN_JAILS) {
    const r = await run('sudo', ['-n', '/usr/bin/fail2ban-client', 'status', jail]);
    if (r.code !== 0) continue;
    for (const ip of parseBannedIps(r.stdout)) out.push({ ip, jail });
  }
  return out;
}

/**
 * v0.0.127 — per-jail counters surfaced to the admin UI so operators can
 * see auto-ban activity that has already expired. Without this the panel
 * only shows what's banned RIGHT NOW; ff-host-docs' default 1h bantime
 * means an aggressive bot that hit /pdf-stream brute-force three hours
 * ago is invisible.
 *
 *   currently_banned  : equal to listBanned().length filtered by jail
 *   currently_failed  : matches accumulating toward the maxretry threshold
 *   total_banned      : cumulative ban count since fail2ban (re)started
 *   total_failed      : cumulative match count since fail2ban (re)started
 *   exists            : false when the jail is configured but inactive
 *                       (e.g. f2b refused to load filter), so the UI
 *                       can render an explanatory note instead of "0".
 */
export interface JailCounters {
  jail: Jail;
  exists: boolean;
  currently_banned: number;
  total_banned: number;
  currently_failed: number;
  total_failed: number;
  banned_ips: string[];
}

export async function listJailCounters(): Promise<JailCounters[]> {
  const out: JailCounters[] = [];
  for (const jail of KNOWN_JAILS) {
    const r = await run('sudo', ['-n', '/usr/bin/fail2ban-client', 'status', jail]);
    if (r.code !== 0) {
      out.push({
        jail,
        exists: false,
        currently_banned: 0,
        total_banned: 0,
        currently_failed: 0,
        total_failed: 0,
        banned_ips: [],
      });
      continue;
    }
    out.push({
      jail,
      exists: true,
      currently_banned: parseInt0(/Currently banned:\s+(\d+)/, r.stdout),
      total_banned: parseInt0(/Total banned:\s+(\d+)/, r.stdout),
      currently_failed: parseInt0(/Currently failed:\s+(\d+)/, r.stdout),
      total_failed: parseInt0(/Total failed:\s+(\d+)/, r.stdout),
      banned_ips: parseBannedIps(r.stdout),
    });
  }
  return out;
}

/**
 * v0.0.127 — recent ban/unban events from /var/log/fail2ban.log. The log
 * format is fixed-prefix:
 *
 *   2026-05-10 19:42:11,123 fail2ban.actions [1234]: NOTICE  [ff-host-docs] Ban 5.6.7.8
 *   2026-05-10 20:42:11,456 fail2ban.actions [1234]: NOTICE  [ff-host-docs] Unban 5.6.7.8
 *
 * We tail-bound the read at MAX_BYTES so a long-running host with
 * megabytes of audit lines doesn't OOM the host-api on every refresh.
 * Returned newest-first.
 */
export interface BanEvent {
  ts: string;
  jail: string;
  action: 'ban' | 'unban' | 'found' | 'restore' | 'other';
  ip: string;
}

const LOG_PATHS = ['/var/log/fail2ban.log', '/var/log/fail2ban.log.1'];
const MAX_BYTES = 256 * 1024;
const EVENT_RE = /^([\d-]+\s[\d:,]+)\s+fail2ban\.\w+\s+\[\d+\]:\s+(?:NOTICE|WARNING|INFO|ERROR)\s+\[([^\]]+)\]\s+(Ban|Unban|Found|Restore)\s+(\S+)/;

export async function recentBanEvents(limit = 100): Promise<BanEvent[]> {
  const fs = await import('node:fs/promises');
  const { constants } = await import('node:fs');
  const events: BanEvent[] = [];
  for (const p of LOG_PATHS) {
    try {
      await fs.access(p, constants.R_OK);
    } catch {
      continue;
    }
    let buf: Buffer;
    try {
      const stat = await fs.stat(p);
      const start = Math.max(0, stat.size - MAX_BYTES);
      const fh = await fs.open(p, 'r');
      try {
        const slice = Buffer.alloc(stat.size - start);
        await fh.read(slice, 0, slice.length, start);
        buf = slice;
      } finally {
        await fh.close();
      }
    } catch {
      continue;
    }
    const lines = buf.toString('utf8').split('\n');
    for (const line of lines) {
      const m = EVENT_RE.exec(line);
      if (!m) continue;
      const [, ts, jail, action, ip] = m;
      if (!isValidIp(ip)) continue;
      const a = action.toLowerCase();
      events.push({
        ts: ts.replace(',', '.'),
        jail,
        action: a === 'ban' ? 'ban' : a === 'unban' ? 'unban' : a === 'found' ? 'found' : a === 'restore' ? 'restore' : 'other',
        ip,
      });
    }
  }
  events.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
  return events.slice(0, limit);
}

export async function unban(ip: string, jail: string): Promise<{ ok: boolean; error?: string }> {
  if (!isValidIp(ip)) return { ok: false, error: 'invalid_ip' };
  if (!isValidJail(jail)) return { ok: false, error: 'invalid_jail' };
  const r = await run('sudo', ['-n', '/usr/bin/fail2ban-client', 'set', jail, 'unbanip', ip]);
  if (r.code !== 0) return { ok: false, error: r.stderr.trim().slice(0, 200) || `exit_${r.code}` };
  return { ok: true };
}

export async function ban(ip: string, jail: string): Promise<{ ok: boolean; error?: string }> {
  if (!isValidIp(ip)) return { ok: false, error: 'invalid_ip' };
  if (!isValidJail(jail)) return { ok: false, error: 'invalid_jail' };
  const r = await run('sudo', ['-n', '/usr/bin/fail2ban-client', 'set', jail, 'banip', ip]);
  if (r.code !== 0) return { ok: false, error: r.stderr.trim().slice(0, 200) || `exit_${r.code}` };
  return { ok: true };
}
