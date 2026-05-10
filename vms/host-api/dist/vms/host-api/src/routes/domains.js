"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.domainsRoutes = domainsRoutes;
const config_1 = require("../config");
const nginx_1 = require("../lib/nginx");
const certbot_1 = require("../lib/certbot");
async function domainsRoutes(app) {
    // Attach a domain to a site: write nginx conf, reload, then run certbot.
    app.post('/sites/:slug/domains', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const domain = (req.body?.domain || '').trim().toLowerCase();
        if (!(0, nginx_1.isValidDomain)(domain)) {
            reply.code(400);
            return { error: 'invalid_domain' };
        }
        try {
            await (0, nginx_1.writeSiteConf)(slug, domain);
        }
        catch (e) {
            reply.code(500);
            return { error: 'nginx_conf_write_failed', detail: e.message };
        }
        const test = await (0, nginx_1.nginxTest)();
        if (!test.ok) {
            reply.code(500);
            return { error: 'nginx_test_failed', stderr: test.stderr.slice(-2000) };
        }
        const reload = await (0, nginx_1.nginxReload)();
        if (!reload.ok) {
            reply.code(500);
            return { error: 'nginx_reload_failed', stderr: reload.stderr.slice(-2000) };
        }
        // Admin is responsible for DNS preflight. We just run certbot here.
        const cb = await (0, certbot_1.runCertbot)(domain);
        if (!cb.ok) {
            reply.code(500);
            return { error: 'certbot_failed', code: cb.code, stderr: cb.stderr.slice(-2000) };
        }
        // certbot --nginx edits nginx config in-place and reloads. Run our reload again for safety.
        await (0, nginx_1.nginxReload)();
        return { ok: true, domain };
    });
    app.delete('/sites/:slug/domains', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        await (0, nginx_1.removeSiteConf)(slug);
        const reload = await (0, nginx_1.nginxReload)();
        if (!reload.ok) {
            reply.code(500);
            return { error: 'nginx_reload_failed', stderr: reload.stderr.slice(-2000) };
        }
        return { ok: true };
    });
}
//# sourceMappingURL=domains.js.map