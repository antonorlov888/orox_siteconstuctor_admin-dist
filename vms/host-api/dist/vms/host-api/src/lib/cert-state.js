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
exports.readCertExpiry = readCertExpiry;
exports.parseCertExpiryJson = parseCertExpiryJson;
const fs = __importStar(require("node:fs"));
const STATE_PATH = '/var/lib/ff-host/cert_expiry.json';
function readCertExpiry(path = STATE_PATH) {
    let raw;
    try {
        raw = fs.readFileSync(path, 'utf8');
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return null;
        return null;
    }
    return parseCertExpiryJson(raw);
}
function parseCertExpiryJson(raw) {
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object')
        return null;
    const o = parsed;
    const checked_at = typeof o.checked_at === 'string' ? o.checked_at : '';
    if (!checked_at)
        return null;
    const soonest = o.soonest_expires_at;
    const minDays = o.min_days_remaining;
    const domains = Array.isArray(o.domains)
        ? o.domains.map((d) => {
            if (!d || typeof d !== 'object')
                return null;
            const e = d;
            if (typeof e.name !== 'string' || typeof e.expires_at !== 'string')
                return null;
            return {
                name: e.name,
                domains: typeof e.domains === 'string' ? e.domains : '',
                expires_at: e.expires_at,
                days_remaining: typeof e.days_remaining === 'number' ? e.days_remaining : null,
            };
        }).filter((d) => d != null)
        : [];
    return {
        checked_at,
        certbot_present: o.certbot_present !== false,
        soonest_expires_at: typeof soonest === 'string' ? soonest : null,
        min_days_remaining: typeof minDays === 'number' ? minDays : null,
        domains,
    };
}
//# sourceMappingURL=cert-state.js.map