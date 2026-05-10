"use strict";
// v0.0.80 — per-site investor list.
//
// Storage: /var/sites/<slug>/investors/list.jsonl
//   * append-only event log; each line is { type: 'add'|'remove', email, ts }
//   * current set is the reduce of all events
//
// Why per-site (not central): data sovereignty. Investor PII never leaves
// the host VM. Admin only proxies management ops over the SSH tunnel.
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
exports.addInvestor = addInvestor;
exports.removeInvestor = removeInvestor;
exports.listInvestors = listInvestors;
exports.isInvestor = isInvestor;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const config_1 = require("../config");
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LEN = 254;
function listFile(slug) {
    const cfg = (0, config_1.loadConfig)();
    return path.join(cfg.sitesDir, slug, 'investors', 'list.jsonl');
}
async function addInvestor(slug, emailRaw) {
    if (!SLUG_RE.test(slug))
        throw new Error('invalid_slug');
    const email = (emailRaw || '').trim().toLowerCase();
    if (!email || email.length > MAX_EMAIL_LEN || !EMAIL_RE.test(email))
        throw new Error('invalid_email');
    const current = new Set(await listInvestors(slug));
    if (current.has(email))
        return { added: false, email };
    const ev = { type: 'add', email, ts: new Date().toISOString() };
    const file = listFile(slug);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.appendFile(file, JSON.stringify(ev) + '\n', { mode: 0o640 });
    return { added: true, email };
}
async function removeInvestor(slug, emailRaw) {
    if (!SLUG_RE.test(slug))
        throw new Error('invalid_slug');
    const email = (emailRaw || '').trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email))
        throw new Error('invalid_email');
    const current = new Set(await listInvestors(slug));
    if (!current.has(email))
        return { removed: false, email };
    const ev = { type: 'remove', email, ts: new Date().toISOString() };
    const file = listFile(slug);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.appendFile(file, JSON.stringify(ev) + '\n', { mode: 0o640 });
    return { removed: true, email };
}
async function listInvestors(slug) {
    if (!SLUG_RE.test(slug))
        throw new Error('invalid_slug');
    const file = listFile(slug);
    if (!fs.existsSync(file))
        return [];
    const raw = await fsp.readFile(file, 'utf8');
    const set = new Set();
    for (const line of raw.split('\n')) {
        const t = line.trim();
        if (!t)
            continue;
        let ev;
        try {
            ev = JSON.parse(t);
        }
        catch {
            continue;
        }
        const email = (ev.email || '').toLowerCase();
        if (!EMAIL_RE.test(email))
            continue;
        if (ev.type === 'add')
            set.add(email);
        else if (ev.type === 'remove')
            set.delete(email);
    }
    return Array.from(set).sort();
}
async function isInvestor(slug, email) {
    const list = await listInvestors(slug);
    return list.includes((email || '').toLowerCase());
}
//# sourceMappingURL=investors.js.map