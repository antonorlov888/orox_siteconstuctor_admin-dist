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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderSite = renderSite;
const node_child_process_1 = require("node:child_process");
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const proper_lockfile_1 = __importDefault(require("proper-lockfile"));
const config_1 = require("../config");
// Spawn the renderer CLI under a per-slug lock and, on success, atomic-rename into place.
// Renderer is responsible for producing /var/www/<slug>.new/; this function performs
// the double rename: <slug> -> <slug>.prev, <slug>.new -> <slug>.
async function renderSite(slug) {
    if (!config_1.SLUG_RE.test(slug))
        throw new Error(`invalid_slug: ${slug}`);
    const cfg = (0, config_1.loadConfig)();
    // Lock per slug (file must exist — use site root). Renderer CLI also reads it.
    const lockTarget = path.join(cfg.sitesDir, slug);
    await fsp.mkdir(lockTarget, { recursive: true });
    const release = await proper_lockfile_1.default.lock(lockTarget, { retries: { retries: 5, minTimeout: 200, maxTimeout: 1000 } });
    try {
        const result = await runRenderer(slug, cfg.rendererCli);
        if (!result.ok)
            return result;
        const www = path.join(cfg.wwwDir, slug);
        const wwwNew = path.join(cfg.wwwDir, slug + '.new');
        const wwwPrev = path.join(cfg.wwwDir, slug + '.prev');
        if (!fs.existsSync(wwwNew)) {
            return { ok: false, code: 1, stdout: result.stdout, stderr: result.stderr + `\nrender output missing: ${wwwNew}` };
        }
        // Swap: current -> prev (deleting any older prev), new -> current. rename(2) is atomic on same filesystem.
        await fsp.rm(wwwPrev, { recursive: true, force: true });
        if (fs.existsSync(www)) {
            await fsp.rename(www, wwwPrev);
        }
        await fsp.rename(wwwNew, www);
        return result;
    }
    finally {
        try {
            await release();
        }
        catch { /* swallow */ }
    }
}
function runRenderer(slug, cliPath) {
    return new Promise((resolve) => {
        const child = (0, node_child_process_1.spawn)('node', [cliPath, slug], {
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env },
        });
        const out = [];
        const err = [];
        child.stdout.on('data', (d) => out.push(Buffer.from(d)));
        child.stderr.on('data', (d) => err.push(Buffer.from(d)));
        child.on('error', (e) => {
            resolve({ ok: false, code: -1, stdout: Buffer.concat(out).toString('utf8'), stderr: (Buffer.concat(err).toString('utf8') + '\n' + e.message).trim() });
        });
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
//# sourceMappingURL=render.js.map