"use strict";
// v0.0.86 — point-in-time host stats: disk usage of /var/sites, free RAM,
// 1-min loadavg, kernel uptime. The admin dashboard polls this on host
// page load; heartbeat (separate codepath) snapshots it daily.
//
// We use Node built-ins only:
//   * fs.statfs      → block-device usage for /var/sites mount
//   * os.totalmem    → physical RAM
//   * os.freemem     → free RAM (kernel free + buffers/cache from /proc on Linux)
//   * os.loadavg     → 1/5/15-minute loadavg
//   * os.uptime      → seconds since boot
//
// fs.statfs landed in Node 19.6; CLAUDE.md pins Node 20+ so we can rely on it.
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
exports.collectHostStats = collectHostStats;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const os = __importStar(require("node:os"));
const config_1 = require("../config");
async function statfsSafe(path) {
    try {
        // statfs in Node returns bigint when bigint:true; we don't use that for
        // back-compat. The numbers fit comfortably in 53-bit safe integers for
        // any sane FS up to ~9 PiB.
        const r = await fsp.statfs(path);
        return {
            blocks: BigInt(r.blocks),
            bfree: BigInt(r.bfree),
            bavail: BigInt(r.bavail),
            bsize: BigInt(r.bsize),
        };
    }
    catch {
        return null;
    }
}
async function collectHostStats() {
    const cfg = (0, config_1.loadConfig)();
    const ts = new Date().toISOString();
    const cpus = os.cpus().length;
    const totalRam = os.totalmem();
    const freeRam = os.freemem();
    // Disk for /var/sites. Falls back to the parent if the dir doesn't exist.
    const probe = fs.existsSync(cfg.sitesDir) ? cfg.sitesDir : '/';
    const fsr = await statfsSafe(probe);
    const sitesDisk = fsr ? {
        total: Number(fsr.blocks * fsr.bsize),
        free: Number(fsr.bavail * fsr.bsize),
        used: Number((fsr.blocks - fsr.bfree) * fsr.bsize),
        pct_used: Number(fsr.blocks) === 0 ? 0 : Math.round(Number((fsr.blocks - fsr.bfree)) / Number(fsr.blocks) * 1000) / 10,
    } : { total: 0, free: 0, used: 0, pct_used: 0 };
    return {
        ts,
        sites_disk: sitesDisk,
        ram: {
            total: totalRam,
            free: freeRam,
            used: totalRam - freeRam,
            pct_used: totalRam === 0 ? 0 : Math.round((totalRam - freeRam) / totalRam * 1000) / 10,
        },
        loadavg: os.loadavg(),
        uptime_seconds: Math.floor(os.uptime()),
        cpus,
    };
}
//# sourceMappingURL=host-stats.js.map