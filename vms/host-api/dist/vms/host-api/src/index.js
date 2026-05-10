"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildApp = buildApp;
const fastify_1 = __importDefault(require("fastify"));
const config_1 = require("./config");
const auth_1 = require("./plugins/auth");
const audit_1 = require("./plugins/audit");
const rate_limit_1 = require("./plugins/rate-limit");
const healthz_1 = require("./routes/healthz");
const capabilities_1 = require("./routes/capabilities");
const sites_1 = require("./routes/sites");
const assets_1 = require("./routes/assets");
const documents_1 = require("./routes/documents");
const domains_1 = require("./routes/domains");
const self_update_1 = require("./routes/self-update");
const snapshots_1 = require("./routes/snapshots");
const qa_1 = require("./routes/qa");
const investor_1 = require("./routes/investor");
const capital_1 = require("./routes/capital");
const compliance_1 = require("./routes/compliance");
const fail2ban_1 = require("./routes/fail2ban");
const visits_1 = require("./routes/visits");
const MAX_JSON_BYTES = 2 * 1024 * 1024; // 2 MiB for site configs
const MAX_BINARY_BYTES = 50 * 1024 * 1024; // 50 MiB for PDFs/images (routes enforce per-type caps)
async function buildApp() {
    const cfg = (0, config_1.loadConfig)();
    const app = (0, fastify_1.default)({
        logger: { level: process.env.LOG_LEVEL || 'info' },
        bodyLimit: MAX_BINARY_BYTES,
        // iter-3 B9: trust 127.0.0.1 only. Two paths reach us:
        //   1. Admin via SSH tunnel — TCP source 127.0.0.1, no X-Forwarded-For.
        //      Fastify keeps req.ip = 127.0.0.1, identical to old behaviour.
        //   2. Public visitor via local nginx → 127.0.0.1:3001 — TCP source
        //      is again 127.0.0.1 BUT nginx sets X-Real-IP / X-Forwarded-For.
        //      Pre-iter-3 those headers were ignored, so req.ip was always
        //      127.0.0.1 for every visitor and viewer-IP audit entries
        //      collapsed to '127.0.0.x'. Trusting 127.0.0.1 lets fastify
        //      hop X-Forwarded-For exactly once and recover the real
        //      client IP.
        // Limiting to 127.0.0.1 means we don't blindly trust XFF from
        // arbitrary callers — only the locally-bound nginx can populate it.
        trustProxy: '127.0.0.1',
    });
    // Register hooks at the top level (no encapsulation).
    (0, auth_1.registerAuth)(app);
    (0, rate_limit_1.registerRateLimit)(app);
    (0, audit_1.registerAudit)(app);
    // Catch-all binary parser — the routes themselves validate Content-Type + magic bytes.
    // We accept any content-type so we can return a precise 400 from the route instead of Fastify's
    // generic 415. Routes using JSON get that body via the JSON parser below.
    app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    // Raise JSON body limit separately (site configs can be large-ish).
    app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: MAX_JSON_BYTES }, (_req, body, done) => {
        try {
            done(null, body.length ? JSON.parse(body) : {});
        }
        catch (e) {
            done(e);
        }
    });
    // Routes
    await app.register(healthz_1.healthzRoutes);
    await app.register(capabilities_1.capabilitiesRoutes);
    await app.register(sites_1.sitesRoutes);
    await app.register(assets_1.assetsRoutes);
    await app.register(documents_1.documentsRoutes);
    await app.register(domains_1.domainsRoutes);
    await app.register(self_update_1.selfUpdateRoutes);
    await app.register(snapshots_1.snapshotsRoutes);
    await app.register(qa_1.qaRoutes);
    await app.register(investor_1.investorRoutes);
    await app.register(capital_1.capitalRoutes);
    await app.register(compliance_1.complianceRoutes);
    await app.register(fail2ban_1.fail2banRoutes);
    await app.register(visits_1.visitsRoutes);
    return app;
}
async function main() {
    const cfg = (0, config_1.loadConfig)();
    const app = await buildApp();
    try {
        await app.listen({ host: cfg.bindHost, port: cfg.bindPort });
        // v0.1.0 (Plan C) — surface the per-customer build tag in the very
        // first log line. journalctl -u ff-host-api | head -2 immediately
        // identifies which customer's tarball this host was built from. The
        // RELEASE_* env vars are set by admin's `bootstrap.sh` (which inherits
        // them from `install.sh`'s bake step). On a stand-alone host-api unit
        // the values default to "public-trial / v0.0.0-dev".
        const customerId = process.env.RELEASE_CUSTOMER_ID || 'public-trial';
        const releaseTag = process.env.RELEASE_TAG || 'v0.0.0-dev';
        app.log.info(`ff-host-api ${releaseTag} built for ${customerId} listening on ${cfg.bindHost}:${cfg.bindPort}`);
    }
    catch (e) {
        app.log.error(e);
        process.exit(1);
    }
}
// Start the server when invoked directly (the dist shim require()s this
// module). Tests can import buildApp() without triggering listen() by
// setting FF_SKIP_AUTOSTART=1. Listening is also skipped when this module
// is imported as a transitive dep — the dist shim is the only legitimate
// caller, and it sets FF_SKIP_AUTOSTART implicitly via the env it ships.
if (process.env.FF_SKIP_AUTOSTART !== '1') {
    main().catch((e) => { process.stderr.write(`fatal: ${e.stack || e}\n`); process.exit(1); });
}
//# sourceMappingURL=index.js.map