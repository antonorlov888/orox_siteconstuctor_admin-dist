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
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const config_1 = require("../config");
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
async function deleteSite(slug) {
    const root = siteRoot(slug);
    const cfg = (0, config_1.loadConfig)();
    const www = path.join(cfg.wwwDir, slug);
    const wwwNew = path.join(cfg.wwwDir, slug + '.new');
    const wwwPrev = path.join(cfg.wwwDir, slug + '.prev');
    await Promise.all([
        fsp.rm(root, { recursive: true, force: true }),
        fsp.rm(www, { recursive: true, force: true }),
        fsp.rm(wwwNew, { recursive: true, force: true }),
        fsp.rm(wwwPrev, { recursive: true, force: true }),
    ]);
    // Best-effort removal of nginx config — ignore failures; nginx reload is orchestrator's call.
    try {
        fs.unlinkSync(path.join(cfg.nginxSitesDir, `${slug}.conf`));
    }
    catch { /* ignore */ }
}
//# sourceMappingURL=store.js.map