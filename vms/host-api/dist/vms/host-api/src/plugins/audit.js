"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAudit = registerAudit;
const audit_1 = require("../lib/audit");
// Wraps every state-changing response in an audit line.
// We do NOT audit bodies or tokens — only routing + status.
function registerAudit(app) {
    app.addHook('onResponse', async (req, reply) => {
        const method = req.method.toUpperCase();
        if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS')
            return;
        // Never audit /healthz (but it's GET anyway) or /pdf-stream (GET).
        const slug = req.params?.slug;
        // H-4: do NOT trust X-Forwarded-For here. host-api binds 127.0.0.1 and is
        // reached only via the admin's SSH tunnel, so req.ip is always 127.0.0.1.
        // The meaningful admin-VM IP is already captured by the admin's own
        // Postgres audit log at the originating API call. Reading XFF would let
        // any bearer-authenticated caller inject a spoofed actor_ip into the
        // append-only host audit.
        const actorIp = req.ip || 'unknown';
        const routeUrl = req.routeOptions?.url
            || req.routerPath
            || req.url;
        (0, audit_1.audit)({
            ts: new Date().toISOString(),
            route: `${method} ${routeUrl}`,
            slug,
            actor_ip: actorIp,
            status: reply.statusCode,
        });
    });
}
//# sourceMappingURL=audit.js.map