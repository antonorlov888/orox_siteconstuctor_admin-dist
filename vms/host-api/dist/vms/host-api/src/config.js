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
exports.SAFE_PATH_RE = exports.ID_RE = exports.SLUG_RE = void 0;
exports.loadConfig = loadConfig;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
function env(name, fallback) {
    const v = process.env[name];
    if (v !== undefined && v !== '')
        return v;
    if (fallback !== undefined)
        return fallback;
    throw new Error(`Missing required env var: ${name}`);
}
let cached = null;
// Safe slug regex: lowercase letters, digits, dashes. No dots or slashes.
exports.SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
// Safe id regex (documents, assets): letters, digits, dashes, underscores.
exports.ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
// C-1: absolute-path gate for any filesystem path that will end up in shell
// commands (self-update pipeline). Must start with '/', then only safe chars.
// Deliberately stricter than "anything POSIX-legal" — we control the setup.
exports.SAFE_PATH_RE = /^\/[A-Za-z0-9_./-]+$/;
function loadConfig() {
    if (cached)
        return cached;
    const bearerFile = env('FF_BEARER_FILE', '/etc/ff-host/bearer');
    let bearer = '';
    try {
        bearer = fs.readFileSync(bearerFile, 'utf8').trim();
    }
    catch (e) {
        // In dev/test we allow a fallback via env; production bootstrap guarantees the file.
        bearer = env('API_TOKEN', '');
        if (!bearer) {
            // Leave empty; auth plugin will refuse all requests — fail closed.
            bearer = '';
        }
    }
    const repoDir = env('FF_REPO_DIR', '/opt/ff-host');
    // C-1: refuse to boot if FF_REPO_DIR contains shell metacharacters. The
    // self-update pipeline eventually passes repoDir to `bash -c` for the
    // build+restart orchestration, and we rely on this gate to make that safe.
    // Absolute, conventional paths only: letters, digits, /_.- and no spaces.
    if (!exports.SAFE_PATH_RE.test(repoDir)) {
        throw new Error(`FF_REPO_DIR rejected: ${JSON.stringify(repoDir)} fails safe-path gate`);
    }
    const rendererCli = path.join(repoDir, 'renderer', 'dist', 'cli.js');
    let rendererVersion = '0.1.0';
    try {
        const pkg = JSON.parse(fs.readFileSync(path.join(repoDir, 'renderer', 'package.json'), 'utf8'));
        if (pkg.version)
            rendererVersion = pkg.version;
    }
    catch {
        // best-effort — fall through to host-api's own version file if renderer isn't built yet
        try {
            const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
            if (pkg.version)
                rendererVersion = pkg.version;
        }
        catch { /* swallow */ }
    }
    // H-1: independent HS256 key for PDF stream/viewer tokens. Prefer an env
    // override (FF_TOKEN_SECRET), then a file under /etc/ff-host/ written by
    // bootstrap (mode 0400, owned by the service user), then — only when neither
    // exists and the caller isn't bearer-less — fall back to a bearer-derived
    // value so pre-H-1 hosts still mint tokens until the next bootstrap run.
    const tokenSecretFile = env('FF_TOKEN_SECRET_FILE', '/etc/ff-host/token_secret');
    let tokenSecret = process.env.FF_TOKEN_SECRET?.trim() ?? '';
    if (!tokenSecret) {
        try {
            tokenSecret = fs.readFileSync(tokenSecretFile, 'utf8').trim();
        }
        catch {
            // File not present (pre-H-1 bootstrap). Fall back to bearer-derived
            // value so existing installs keep working until the next bootstrap
            // run drops /etc/ff-host/token_secret.
            tokenSecret = bearer ? `ff-host:legacy:${bearer}` : '';
        }
    }
    if (!tokenSecret) {
        // v0.0.25 — production fail-closed. Re-audit caught a hardcoded
        // 'ff-host:insecure-dev-secret' fallback that was reachable when no
        // bearer + no file + no env. We refuse to start instead. Tests must
        // explicitly set FF_TOKEN_SECRET (or write FF_TOKEN_SECRET_FILE)
        // before importing the config module.
        if (process.env.NODE_ENV !== 'test' && !process.env.FF_ALLOW_DEV_TOKEN_SECRET) {
            throw new Error('host-api: refusing to start with no FF_TOKEN_SECRET, no token_secret file, and no bearer. Bootstrap must drop /etc/ff-host/token_secret before host-api comes up.');
        }
        tokenSecret = 'ff-host:insecure-dev-secret-DO-NOT-USE-IN-PROD';
    }
    cached = {
        bindHost: env('HOST_API_BIND', '127.0.0.1'),
        bindPort: Number(env('HOST_API_PORT', '3001')),
        sitesDir: env('FF_SITES_DIR', '/var/sites'),
        wwwDir: env('FF_WWW_DIR', '/var/www'),
        repoDir,
        bearerFile,
        auditFile: env('FF_AUDIT_FILE', '/var/log/ff-host-audit.jsonl'),
        visitsFile: env('FF_VISITS_FILE', '/var/log/ff-host-visits.jsonl'),
        nginxSitesDir: env('FF_NGINX_SITES', '/etc/nginx/sites-enabled'),
        nginxTemplate: env('FF_NGINX_TEMPLATE', path.join(repoDir, 'nginx', 'site.conf.template')),
        adminEmail: env('ADMIN_EMAIL', 'admin@example.com'),
        rendererCli,
        rendererVersion,
        bearer,
        tokenSecret,
        tokenSecretFile,
    };
    return cached;
}
//# sourceMappingURL=config.js.map