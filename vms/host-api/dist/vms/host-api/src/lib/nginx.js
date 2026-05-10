"use strict";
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
exports.isValidDomain = isValidDomain;
exports.nginxSiteConfPath = nginxSiteConfPath;
exports.writeSiteConf = writeSiteConf;
exports.removeSiteConf = removeSiteConf;
exports.nginxReload = nginxReload;
exports.nginxTest = nginxTest;
exports.readConfiguredHosts = readConfiguredHosts;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const node_child_process_1 = require("node:child_process");
const config_1 = require("../config");
// Minimal domain syntax guard. Strict enough to block command injection; does NOT validate DNS.
const DOMAIN_RE = /^(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))+$/;
function isValidDomain(d) { return DOMAIN_RE.test(d); }
function nginxSiteConfPath(slug) {
    if (!config_1.SLUG_RE.test(slug))
        throw new Error(`invalid_slug: ${slug}`);
    // v0.0.25 — namespaced .ff.conf suffix matches the tightened sudoers
    // glob in vms/bootstrap.sh. Operator-managed vhosts using *.conf can't
    // be clobbered by ff-host any more.
    return path.join((0, config_1.loadConfig)().nginxSitesDir, `${slug}.ff.conf`);
}
async function writeSiteConf(slug, domain) {
    if (!isValidDomain(domain))
        throw new Error(`invalid_domain: ${domain}`);
    const cfg = (0, config_1.loadConfig)();
    const target = nginxSiteConfPath(slug);
    // v0.0.108 — preserve an already-LE-attached site conf so a re-run of
    // POST /sites/:slug/domains, a re-bootstrap, or any future code path
    // that calls writeSiteConf() does not silently revert HTTPS to the
    // template's HTTP-only block. ff-certbot is the one path that
    // legitimately rewrites this file (in place, with the LE cert).
    // Detection: existing conf references /etc/letsencrypt/live/<fqdn>/
    // fullchain.pem AND that file exists non-empty.
    // Mirror of the admin-side guard in admin/install.sh write_nginx_conf.
    try {
        const existing = await fsp.readFile(target, 'utf8');
        const m = existing.match(/ssl_certificate\s+(\/etc\/letsencrypt\/live\/[^\s;]+\/fullchain\.pem)/);
        if (m) {
            const certPath = m[1];
            const st = await fsp.stat(certPath).catch(() => null);
            if (st && st.size > 0)
                return;
        }
    }
    catch { /* file missing → first-time write, proceed */ }
    const template = await fsp.readFile(cfg.nginxTemplate, 'utf8');
    const rendered = template
        .replace(/\{\{SLUG\}\}/g, slug)
        .replace(/\{\{DOMAIN\}\}/g, domain)
        .replace(/\{\{WWW_ROOT\}\}/g, path.join(cfg.wwwDir, slug))
        .replace(/\{\{HOST_API_PORT\}\}/g, String(cfg.bindPort));
    // The nginx sites-enabled directory is outside our writable namespace (ProtectSystem=strict).
    // Stage the file under a dir we own, then move it with sudo cp via a shell.
    const staging = path.join(cfg.sitesDir, `${slug}.nginx.conf.tmp`);
    await fsp.writeFile(staging, rendered, { mode: 0o644 });
    await new Promise((resolve, reject) => {
        const c = (0, node_child_process_1.spawn)('sudo', ['-n', 'install', '-m', '0644', staging, target], { stdio: ['ignore', 'pipe', 'pipe'] });
        const e = [];
        c.stderr.on('data', (d) => e.push(Buffer.from(d)));
        c.on('close', (code) => {
            fsp.unlink(staging).catch(() => { });
            if (code === 0)
                resolve();
            else
                reject(new Error(`install_failed: ${Buffer.concat(e).toString('utf8')}`));
        });
        c.on('error', reject);
    });
}
async function removeSiteConf(slug) {
    await new Promise((resolve) => {
        const c = (0, node_child_process_1.spawn)('sudo', ['-n', 'rm', '-f', nginxSiteConfPath(slug)], { stdio: 'ignore' });
        c.on('close', () => resolve());
        c.on('error', () => resolve());
    });
}
function nginxReload() {
    return new Promise((resolve) => {
        // Via sudoers rule — ff-host user may run `sudo nginx -s reload` without a password.
        const child = (0, node_child_process_1.spawn)('sudo', ['-n', 'nginx', '-s', 'reload'], { stdio: ['ignore', 'pipe', 'pipe'] });
        const err = [];
        child.stderr.on('data', (d) => err.push(Buffer.from(d)));
        child.on('error', (e) => resolve({ ok: false, stderr: e.message }));
        child.on('close', (code) => resolve({ ok: code === 0, stderr: Buffer.concat(err).toString('utf8') }));
    });
}
function nginxTest() {
    return new Promise((resolve) => {
        const child = (0, node_child_process_1.spawn)('sudo', ['-n', 'nginx', '-t'], { stdio: ['ignore', 'pipe', 'pipe'] });
        const err = [];
        child.stderr.on('data', (d) => err.push(Buffer.from(d)));
        child.on('error', (e) => resolve({ ok: false, stderr: e.message }));
        child.on('close', (code) => resolve({ ok: code === 0, stderr: Buffer.concat(err).toString('utf8') }));
    });
}
// Read the first server_name directive from our per-site config — used by
// /pdf-stream to validate Referer.
function readConfiguredHosts(slug) {
    try {
        const content = fs.readFileSync(nginxSiteConfPath(slug), 'utf8');
        const m = content.match(/server_name\s+([^;]+);/);
        if (!m)
            return [];
        return m[1]
            .split(/\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
    }
    catch {
        return [];
    }
}
//# sourceMappingURL=nginx.js.map