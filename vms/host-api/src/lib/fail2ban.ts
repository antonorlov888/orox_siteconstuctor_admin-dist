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
