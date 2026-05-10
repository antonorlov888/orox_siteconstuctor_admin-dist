"use strict";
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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.listBanned = listBanned;
exports.listJailCounters = listJailCounters;
exports.recentBanEvents = recentBanEvents;
exports.unban = unban;
exports.ban = ban;
const node_child_process_1 = require("node:child_process");
const KNOWN_JAILS = ['sshd', 'ff-host-public', 'ff-host-docs'];
const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$|^[A-Fa-f0-9:]+$/;
function isValidJail(jail) {
    return KNOWN_JAILS.includes(jail);
}
function isValidIp(ip) {
    return IP_RE.test(ip) && ip.length <= 45;
}
function run(cmd, args) {
    return new Promise((resolve) => {
        const proc = (0, node_child_process_1.spawn)(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        proc.stdout.on('data', (d) => { stdout += d.toString(); });
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', (e) => resolve({ stdout: '', stderr: String(e), code: -1 }));
        proc.on('close', (code) => resolve({ stdout, stderr, code: code ?? -1 }));
    });
}
function parseBannedIps(output) {
    const m = /Banned IP list:\s+([^\n]*)/.exec(output);
    if (!m)
        return [];
    return m[1].split(/\s+/).map((s) => s.trim()).filter((s) => s.length > 0 && isValidIp(s));
}
function parseInt0(re, output) {
    const m = re.exec(output);
    if (!m)
        return 0;
    const n = Number(m[1]);
    return Number.isFinite(n) && n >= 0 ? n : 0;
}
/** Returns a flat list of currently banned IPs across every known jail. */
async function listBanned() {
    const out = [];
    for (const jail of KNOWN_JAILS) {
        const r = await run('sudo', ['-n', '/usr/bin/fail2ban-client', 'status', jail]);
        if (r.code !== 0)
            continue;
        for (const ip of parseBannedIps(r.stdout))
            out.push({ ip, jail });
    }
    return out;
}
async function listJailCounters() {
    const out = [];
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
const LOG_PATHS = ['/var/log/fail2ban.log', '/var/log/fail2ban.log.1'];
const MAX_BYTES = 256 * 1024;
const EVENT_RE = /^([\d-]+\s[\d:,]+)\s+fail2ban\.\w+\s+\[\d+\]:\s+(?:NOTICE|WARNING|INFO|ERROR)\s+\[([^\]]+)\]\s+(Ban|Unban|Found|Restore)\s+(\S+)/;
async function recentBanEvents(limit = 100) {
    const fs = await Promise.resolve().then(() => __importStar(require('node:fs/promises')));
    const { constants } = await Promise.resolve().then(() => __importStar(require('node:fs')));
    const events = [];
    for (const p of LOG_PATHS) {
        try {
            await fs.access(p, constants.R_OK);
        }
        catch {
            continue;
        }
        let buf;
        try {
            const stat = await fs.stat(p);
            const start = Math.max(0, stat.size - MAX_BYTES);
            const fh = await fs.open(p, 'r');
            try {
                const slice = Buffer.alloc(stat.size - start);
                await fh.read(slice, 0, slice.length, start);
                buf = slice;
            }
            finally {
                await fh.close();
            }
        }
        catch {
            continue;
        }
        const lines = buf.toString('utf8').split('\n');
        for (const line of lines) {
            const m = EVENT_RE.exec(line);
            if (!m)
                continue;
            const [, ts, jail, action, ip] = m;
            if (!isValidIp(ip))
                continue;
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
async function unban(ip, jail) {
    if (!isValidIp(ip))
        return { ok: false, error: 'invalid_ip' };
    if (!isValidJail(jail))
        return { ok: false, error: 'invalid_jail' };
    const r = await run('sudo', ['-n', '/usr/bin/fail2ban-client', 'set', jail, 'unbanip', ip]);
    if (r.code !== 0)
        return { ok: false, error: r.stderr.trim().slice(0, 200) || `exit_${r.code}` };
    return { ok: true };
}
async function ban(ip, jail) {
    if (!isValidIp(ip))
        return { ok: false, error: 'invalid_ip' };
    if (!isValidJail(jail))
        return { ok: false, error: 'invalid_jail' };
    const r = await run('sudo', ['-n', '/usr/bin/fail2ban-client', 'set', jail, 'banip', ip]);
    if (r.code !== 0)
        return { ok: false, error: r.stderr.trim().slice(0, 200) || `exit_${r.code}` };
    return { ok: true };
}
//# sourceMappingURL=fail2ban.js.map