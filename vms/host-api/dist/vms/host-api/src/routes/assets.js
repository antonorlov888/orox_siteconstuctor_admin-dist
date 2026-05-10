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
exports.assetsRoutes = assetsRoutes;
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const config_1 = require("../config");
const store_1 = require("../lib/store");
// 25 MiB cap for image/asset uploads.
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
// Allowed asset MIME types → extension (images only in Phase 1).
//
// C-2 (2026-04-23): SVG is DELIBERATELY excluded. Served with its own correct
// MIME, browsers still render inline <script> and event handlers inside the
// file, which is stored XSS on every site visitor. `X-Content-Type-Options:
// nosniff` does not mitigate this — nosniff only affects MIME sniffing, not
// SVG's native scripting surface. DOMPurify with the SVG profile is the fix;
// tracked for Phase 2. Until then, reject svg+xml uploads outright.
const ALLOWED_IMAGE = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
};
// v0.0.127 — favicon-only extension whitelist. ICO is universally safe;
// the renderer's <link rel="icon"> resolver already understands it. SVG
// is INTENTIONALLY still excluded site-wide (stored-XSS surface) — the
// favicon path is no exception, customers who want an SVG favicon must
// upload a PNG/WebP equivalent.
const ALLOWED_FAVICON_IMAGE = {
    ...ALLOWED_IMAGE,
    'image/x-icon': '.ico',
    'image/vnd.microsoft.icon': '.ico',
};
async function assetsRoutes(app) {
    app.put('/sites/:slug/assets/:name', async (req, reply) => {
        const { slug, name } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        if (!config_1.ID_RE.test(name)) {
            reply.code(400);
            return { error: 'invalid_name' };
        }
        const contentType = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
        // v0.0.127 — favicons get a slightly wider type whitelist (adds ICO).
        const allowed = name === 'favicon' ? ALLOWED_FAVICON_IMAGE : ALLOWED_IMAGE;
        if (!contentType || !(contentType in allowed)) {
            reply.code(400);
            return { error: 'unsupported_media_type', accepted: Object.keys(allowed) };
        }
        const ext = allowed[contentType];
        await (0, store_1.ensureSiteDirs)(slug);
        // Receive body. Fastify default body parser handles raw streams only with a parser — we
        // register a content-type parser below that reads up to MAX_ASSET_BYTES.
        const buf = req.body;
        if (!Buffer.isBuffer(buf)) {
            reply.code(400);
            return { error: 'body_not_buffer' };
        }
        if (buf.length === 0) {
            reply.code(400);
            return { error: 'empty_body' };
        }
        if (buf.length > MAX_ASSET_BYTES) {
            reply.code(413);
            return { error: 'too_large' };
        }
        const targetDir = (0, store_1.siteAssetsDir)(slug);
        const finalPath = path.join(targetDir, `${name}${ext}`);
        const tmp = finalPath + '.tmp';
        // Remove any older variant with a different extension for the same logical name.
        try {
            const entries = await fsp.readdir(targetDir);
            for (const e of entries) {
                if (e.startsWith(`${name}.`) && e !== path.basename(finalPath)) {
                    await fsp.unlink(path.join(targetDir, e)).catch(() => { });
                }
            }
        }
        catch { /* ignore */ }
        await fsp.writeFile(tmp, buf, { mode: 0o640 });
        await fsp.rename(tmp, finalPath);
        return { ok: true, path: finalPath, size: buf.length };
    });
}
//# sourceMappingURL=assets.js.map