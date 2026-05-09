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
exports.siteRoot = siteRoot;
exports.siteConfigPath = siteConfigPath;
exports.siteAssetsDir = siteAssetsDir;
exports.siteDocumentsDir = siteDocumentsDir;
exports.ensureSiteDirs = ensureSiteDirs;
exports.listSites = listSites;
exports.readSiteConfig = readSiteConfig;
exports.writeSiteConfigAtomic = writeSiteConfigAtomic;
exports.deleteSite = deleteSite;
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const config_1 = require("../config");
const nginx_1 = require("./nginx");
function siteRoot(slug) {
    if (!config_1.SLUG_RE.test(slug))
        throw new Error(`invalid_slug: ${slug}`);
    return path.join((0, config_1.loadConfig)().sitesDir, slug);
}
function siteConfigPath(slug) {
    return path.join(siteRoot(slug), 'config.json');
}
function siteAssetsDir(slug) {
    return path.join(siteRoot(slug), 'assets');
}
function siteDocumentsDir(slug) {
    return path.join(siteRoot(slug), 'documents');
}
async function ensureSiteDirs(slug) {
    const root = siteRoot(slug);
    await fsp.mkdir(root, { recursive: true });
    await fsp.mkdir(siteAssetsDir(slug), { recursive: true });
    await fsp.mkdir(siteDocumentsDir(slug), { recursive: true });
}
async function listSites() {
    const dir = (0, config_1.loadConfig)().sitesDir;
    try {
        const entries = await fsp.readdir(dir, { withFileTypes: true });
        return entries
            .filter((e) => e.isDirectory() && config_1.SLUG_RE.test(e.name))
            .map((e) => e.name)
            .sort();
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return [];
        throw e;
    }
}
async function readSiteConfig(slug) {
    try {
        const raw = await fsp.readFile(siteConfigPath(slug), 'utf8');
        return JSON.parse(raw);
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return null;
        throw e;
    }
}
async function writeSiteConfigAtomic(slug, config) {
    await ensureSiteDirs(slug);
    const target = siteConfigPath(slug);
    const tmp = target + '.tmp';
    const data = JSON.stringify(config, null, 2) + '\n';
    await fsp.writeFile(tmp, data, { mode: 0o640 });
    await fsp.rename(tmp, target);
}
async function dirSize(p) {
    // sum of file sizes under p; missing dir returns 0. Symlinks are not followed.
    let total = 0;
    let entries;
    try {
        entries = await fsp.readdir(p, { withFileTypes: true });
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return 0;
        throw e;
    }
    for (const ent of entries) {
        const child = path.join(p, ent.name);
        if (ent.isDirectory()) {
            total += await dirSize(child);
        }
        else if (ent.isFile()) {
            try {
                const st = await fsp.lstat(child);
                total += st.size;
            }
            catch { /* ignore */ }
        }
    }
    return total;
}
async function pathExists(p) {
    try {
        await fsp.stat(p);
        return true;
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return false;
        throw e;
    }
}
async function deleteSite(slug) {
    const root = siteRoot(slug);
    const cfg = (0, config_1.loadConfig)();
    const www = path.join(cfg.wwwDir, slug);
    const wwwNew = path.join(cfg.wwwDir, slug + '.new');
    const wwwPrev = path.join(cfg.wwwDir, slug + '.prev');
    const [siteBytes, wwwBytes, wwwNewBytes, wwwPrevBytes] = await Promise.all([
        dirSize(root),
        dirSize(www),
        dirSize(wwwNew),
        dirSize(wwwPrev),
    ]);
    const [siteExisted, wwwExisted, wwwNewExisted, wwwPrevExisted] = await Promise.all([
        pathExists(root), pathExists(www), pathExists(wwwNew), pathExists(wwwPrev),
    ]);
    await Promise.all([
        fsp.rm(root, { recursive: true, force: true }),
        fsp.rm(www, { recursive: true, force: true }),
        fsp.rm(wwwNew, { recursive: true, force: true }),
        fsp.rm(wwwPrev, { recursive: true, force: true }),
    ]);
    // v0.0.74 — proper nginx cleanup. Old code unlinked the wrong path
    // (`<slug>.conf`); the actual file is `<slug>.ff.conf` (vms/host-api/src/lib/nginx.ts:21).
    // Use the same removeSiteConf() helper as detachDomain() so sudoers + path
    // stay consistent. Reload nginx so the now-orphaned upstream stops being
    // probed.
    let nginxConfRemoved = false;
    let nginxReloaded = false;
    try {
        const confPath = path.join(cfg.nginxSitesDir, `${slug}.ff.conf`);
        const confExisted = await pathExists(confPath);
        await (0, nginx_1.removeSiteConf)(slug);
        if (confExisted) {
            nginxConfRemoved = !(await pathExists(confPath));
        }
        if (nginxConfRemoved) {
            const r = await (0, nginx_1.nginxReload)();
            nginxReloaded = r.ok;
        }
    }
    catch { /* ignore — best-effort */ }
    return {
        bytes_freed: siteBytes + wwwBytes + wwwNewBytes + wwwPrevBytes,
        removed: {
            sites: siteExisted,
            www: wwwExisted,
            www_new: wwwNewExisted,
            www_prev: wwwPrevExisted,
            nginx_conf: nginxConfRemoved,
        },
        nginx_reloaded: nginxReloaded,
    };
}
//# sourceMappingURL=store.js.map