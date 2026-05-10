"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runCertbot = runCertbot;
const node_child_process_1 = require("node:child_process");
const config_1 = require("../config");
const nginx_1 = require("./nginx");
// F-03: host-api no longer invokes certbot directly with arbitrary args. It
// calls /usr/local/bin/ff-certbot, a root-owned wrapper that accepts only a
// --domain <fqdn> argument. Sudoers grants NOPASSWD on the wrapper path.
// Admin is responsible for DNS preflight before calling this.
function runCertbot(domain) {
    if (!(0, nginx_1.isValidDomain)(domain)) {
        return Promise.resolve({ ok: false, code: -1, stdout: '', stderr: `invalid_domain: ${domain}` });
    }
    const cfg = (0, config_1.loadConfig)();
    return new Promise((resolve) => {
        const child = (0, node_child_process_1.spawn)('sudo', 
        // v0.0.42: --preserve-env=ADMIN_EMAIL is REQUIRED. sudo's default is to
        // reset the environment for the target process, so passing ADMIN_EMAIL
        // via Node's `env: {...}` only sets it on the sudo wrapper, not on
        // ff-certbot. Without --preserve-env, ff-certbot falls through to its
        // `admin@example.com` default and Let's Encrypt rejects with
        // "ACME server believes admin@example.com is an invalid email".
        ['-n', '--preserve-env=ADMIN_EMAIL', '/usr/local/bin/ff-certbot', '--domain', domain], {
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, ADMIN_EMAIL: cfg.adminEmail },
        });
        const out = [];
        const err = [];
        child.stdout.on('data', (d) => out.push(Buffer.from(d)));
        child.stderr.on('data', (d) => err.push(Buffer.from(d)));
        child.on('error', (e) => resolve({ ok: false, code: -1, stdout: '', stderr: e.message }));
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
//# sourceMappingURL=certbot.js.map