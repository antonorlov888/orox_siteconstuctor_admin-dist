"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sitesRoutes = sitesRoutes;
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