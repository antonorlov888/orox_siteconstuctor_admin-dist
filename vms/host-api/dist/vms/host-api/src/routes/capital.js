"use strict";
// v0.0.82 — capital tracker per-LP row reader.
//
// GET /sites/:slug/capital/me
//   Reads the investor session cookie, then returns ONLY the row whose
//   `investor_email` matches the authenticated email. 401 if no cookie,
//   404 if no matching row, 200 with `{ row, currency, show_nav_history }`
//   otherwise. The row never leaks to anyone other than the LP it belongs to.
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
exports.capitalRoutes = capitalRoutes;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const config_1 = require("../config");
const investor_token_1 = require("../lib/investor-token");
function readCookie(req, slug) {
    const raw = (req.headers.cookie || '');
    if (!raw)
        return undefined;
    const want = `ff_inv_${slug}=`;
    for (const piece of raw.split(';')) {
        const t = piece.trim();
        if (t.startsWith(want))
            return t.slice(want.length);
    }
    return undefined;
}
function readCapitalBlock(slug) {
    const cfg = (0, config_1.loadConfig)();
    const p = path.join(cfg.sitesDir, slug, 'config.json');
    try {
        const data = JSON.parse(fs.readFileSync(p, 'utf8'));
        for (const b of data.blocks ?? []) {
            if (b.type === 'capital' && b.visible !== false)
                return b;
        }
    }
    catch { /* fall through */ }
    return null;
}
async function capitalRoutes(app) {
    app.get('/sites/:slug/capital/me', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const t = readCookie(req, slug);
        if (!t) {
            reply.code(401);
            return { error: 'no_session' };
        }
        const v = (0, investor_token_1.verifySession)(t, { slug });
        if (!v.ok) {
            reply.code(401);
            return { error: `session_${v.error}` };
        }
        const block = readCapitalBlock(slug);
        if (!block) {
            reply.code(404);
            return { error: 'no_capital_block' };
        }
        const me = (v.claims.email || '').toLowerCase();
        const row = (block.rows ?? []).find((r) => (r.investor_email || '').toLowerCase() === me);
        if (!row) {
            reply.code(404);
            return { error: 'no_row_for_investor' };
        }
        // Pass through only the row that matches; never leak the full list.
        // Coerce nav_history to a clean shape so a hand-edited config can't
        // smuggle weird types into the public response.
        const navHistory = block.show_nav_history && Array.isArray(row.nav_history)
            ? row.nav_history
                .filter((p) => typeof p?.ts === 'string' && typeof p?.nav === 'number')
                .map((p) => ({ ts: p.ts, nav: p.nav }))
            : undefined;
        reply.header('Cache-Control', 'private, no-store');
        return {
            currency: typeof block.currency === 'string' ? block.currency : 'USD',
            show_nav_history: block.show_nav_history === true,
            row: {
                committed: typeof row.committed === 'number' ? row.committed : 0,
                called: typeof row.called === 'number' ? row.called : 0,
                distributed: typeof row.distributed === 'number' ? row.distributed : 0,
                nav: typeof row.nav === 'number' ? row.nav : 0,
                last_updated: typeof row.last_updated === 'string' ? row.last_updated : undefined,
                nav_history: navHistory,
            },
        };
    });
}
//# sourceMappingURL=capital.js.map