"use strict";
// v0.0.83 — compliance bundle export route.
//
//   GET /sites/:slug/compliance-bundle  → bearer; streams tar.gz
//
// Body Content-Disposition uses the `leaf` directory name + `.tar.gz`
// so the operator's browser saves something like
// `site-demo-2026-05-09T12-34-56-789Z.tar.gz`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.complianceRoutes = complianceRoutes;
const config_1 = require("../config");
const compliance_bundle_1 = require("../lib/compliance-bundle");
async function complianceRoutes(app) {
    app.get('/sites/:slug/compliance-bundle', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        let bundle;
        try {
            bundle = await (0, compliance_bundle_1.buildBundle)(slug);
        }
        catch (e) {
            const msg = e.message;
            if (msg === 'site_not_found') {
                reply.code(404);
                return { error: msg };
            }
            reply.code(500);
            return { error: msg };
        }
        const stream = bundle.stream();
        stream.on('end', () => { void bundle.cleanup(); });
        stream.on('error', () => { void bundle.cleanup(); });
        reply.header('Content-Type', 'application/gzip');
        reply.header('Content-Disposition', `attachment; filename="${bundle.leaf}.tar.gz"`);
        reply.header('Cache-Control', 'private, no-store');
        return reply.send(stream);
    });
}
//# sourceMappingURL=compliance.js.map