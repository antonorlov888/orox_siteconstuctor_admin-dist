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
Object.defineProperty(exports, "__esModule", { value: true });
exports.listBanned = listBanned;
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