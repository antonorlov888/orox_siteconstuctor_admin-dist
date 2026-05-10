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
exports.sitesRoutes = sitesRoutes;
const path = __importStar(require("node:path"));
const blocks_1 = require("../types/blocks");
const config_1 = require("../config");
const store_1 = require("../lib/store");
const render_1 = require("../lib/render");
function validateConfigShape(cfg) {
    if (!cfg || typeof cfg !== 'object')
        return 'not_object';
    const c = cfg;
    if (typeof c.slug !== 'string' || !config_1.SLUG_RE.test(c.slug))
        return 'invalid_slug';
    if (typeof c.schema_version !== 'number')
        return 'missing_schema_version';
    if (!blocks_1.SUPPORTED_SCHEMA_VERSIONS.includes(c.schema_version)) {
        return `unsupported_schema_version:${c.schema_version}`;
    }
    if (!Array.isArray(c.blocks))
        return 'blocks_not_array';
    // Pre-resolve docs root for the path-confinement check below.
    const docsDirResolved = path.resolve((0, store_1.siteDocumentsDir)(c.slug));
    // Light per-block shape check — renderer will reject anything else at render time.
    for (const b of c.blocks) {
        if (!b || typeof b !== 'object')
            return 'block_not_object';
        if (typeof b.type !== 'string')
            return 'block_missing_type';
        if (typeof b.id !== 'string')
            return 'block_missing_id';
        if (typeof b.order !== 'number')
            return 'block_missing_order';
        // v0.0.107 — file_ref must resolve UNDER the site's documents/ tree.
        // v0.0.103 over-rejected by banning all absolute paths, which broke the
        // legitimate asset-upload flow that returns paths like
        // /var/sites/<slug>/documents/<file>.pdf. Restore that flow but keep the
        // confinement check: absolute paths outside docsDir, or relative paths
        // that traverse out via "..", are still rejected — same semantics as the
        // runtime resolver in routes/documents.ts.
        if (b.type === 'documents' && Array.isArray(b.rows)) {
            for (const r of b.rows) {
                const ref = r?.file_ref;
                if (typeof ref !== 'string' || ref === '')
                    continue; // empty rows are allowed
                const abs = path.isAbsolute(ref) ? ref : path.join(docsDirResolved, ref);
                const resolved = path.resolve(abs);
                if (resolved !== docsDirResolved && !resolved.startsWith(docsDirResolved + path.sep)) {
                    return 'invalid_file_ref_outside_docs_dir';
                }
            }
        }
    }
    return null;
}
async function sitesRoutes(app) {
    app.get('/sites', async () => {
        // Return rich objects so admin can list sites with version + last update
        // without N round-trips. Admin's hostClient.listSites expects
        // HostSiteSummary[] with {slug, version, updated_at}.
        const slugs = await (0, store_1.listSites)();
        const sites = await Promise.all(slugs.map(async (slug) => {
            const cfg = await (0, store_1.readSiteConfig)(slug);
            return {
                slug,
                version: cfg?.version ?? null,
                updated_at: cfg?.updated_at ?? null,
            };
        }));
        return { sites };
    });
    app.get('/sites/:slug', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const config = await (0, store_1.readSiteConfig)(slug);
        if (!config) {
            reply.code(404);
            return { error: 'not_found' };
        }
        return config;
    });
    app.put('/sites/:slug', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const err = validateConfigShape(req.body);
        if (err) {
            reply.code(400);
            return { error: err };
        }
        const incoming = req.body;
        if (incoming.slug !== slug) {
            reply.code(400);
            return { error: 'slug_mismatch' };
        }
        const existing = await (0, store_1.readSiteConfig)(slug);
        const now = new Date().toISOString();
        const toWrite = {
            ...incoming,
            created_at: existing?.created_at ?? incoming.created_at ?? now,
            updated_at: now,
            version: (existing?.version ?? 0) + 1,
        };
        await (0, store_1.ensureSiteDirs)(slug);
        await (0, store_1.writeSiteConfigAtomic)(slug, toWrite);
        // Render synchronously; admin only sees 200 on exit 0.
        const render = await (0, render_1.renderSite)(slug);
        if (!render.ok) {
            reply.code(500);
            return { error: 'render_failed', code: render.code, stderr: render.stderr.slice(-2000) };
        }
        return { ok: true, version: toWrite.version, root: (0, store_1.siteRoot)(slug) };
    });
    app.delete('/sites/:slug', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        // v0.0.74 — return what was freed so admin can audit the purge.
        const report = await (0, store_1.deleteSite)(slug);
        return { ok: true, ...report };
    });
}
//# sourceMappingURL=sites.js.map