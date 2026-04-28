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
const MAX_JSON_BYTES = 2 * 1024 * 1024; // 2 MiB for site configs
const MAX_BINARY_BYTES = 50 * 1024 * 1024; // 50 MiB for PDFs/images (routes enforce per-type caps)
async function buildApp() {
    const cfg = (0, config_1.loadConfig)();
    const app = (0, fastify_1.default)({
        logger: { level: process.env.LOG_LEVEL || 'info' },
        bodyLimit: MAX_BINARY_BYTES,
        trustProxy: false, // admin reaches us via SSH tunnel — Fastify sees 127.0.0.1 client directly.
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
    return app;
}
async function main() {
    const cfg = (0, config_1.loadConfig)();
    const app = await buildApp();
    try {
        await app.listen({ host: cfg.bindHost, port: cfg.bindPort });
        app.log.info(`ff-host-api listening on ${cfg.bindHost}:${cfg.bindPort}`);
    }
    catch (e) {
        app.log.error(e);
        process.exit(1);
    }
}
// Always start the server when this file is loaded (the dist shim require()s this module).
main().catch((e) => { process.stderr.write(`fatal: ${e.stack || e}\n`); process.exit(1); });
//# sourceMappingURL=index.js.map