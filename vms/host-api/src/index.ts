import Fastify, { type FastifyInstance } from 'fastify';
import { loadConfig } from './config';
import { registerAuth } from './plugins/auth';
import { registerAudit } from './plugins/audit';
import { registerRateLimit } from './plugins/rate-limit';
import { healthzRoutes } from './routes/healthz';
import { capabilitiesRoutes } from './routes/capabilities';
import { sitesRoutes } from './routes/sites';
import { assetsRoutes } from './routes/assets';
import { documentsRoutes } from './routes/documents';
import { domainsRoutes } from './routes/domains';
import { selfUpdateRoutes } from './routes/self-update';
import { snapshotsRoutes } from './routes/snapshots';
import { qaRoutes } from './routes/qa';
import { investorRoutes } from './routes/investor';
import { capitalRoutes } from './routes/capital';
import { complianceRoutes } from './routes/compliance';
import { fail2banRoutes } from './routes/fail2ban';
import { visitsRoutes } from './routes/visits';

const MAX_JSON_BYTES = 2 * 1024 * 1024;       // 2 MiB for site configs
const MAX_BINARY_BYTES = 50 * 1024 * 1024;    // 50 MiB for PDFs/images (routes enforce per-type caps)

export async function buildApp(): Promise<FastifyInstance> {
  const cfg = loadConfig();
  const app = Fastify({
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
  registerAuth(app);
  registerRateLimit(app);
  registerAudit(app);

  // Catch-all binary parser — the routes themselves validate Content-Type + magic bytes.
  // We accept any content-type so we can return a precise 400 from the route instead of Fastify's
  // generic 415. Routes using JSON get that body via the JSON parser below.
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  // Raise JSON body limit separately (site configs can be large-ish).
  app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: MAX_JSON_BYTES }, (_req, body, done) => {
    try {
      done(null, (body as string).length ? JSON.parse(body as string) : {});
    } catch (e) {
      done(e as Error);
    }
  });

  // Routes
  await app.register(healthzRoutes);
  await app.register(capabilitiesRoutes);
  await app.register(sitesRoutes);
  await app.register(assetsRoutes);
  await app.register(documentsRoutes);
  await app.register(domainsRoutes);
  await app.register(selfUpdateRoutes);
  await app.register(snapshotsRoutes);
  await app.register(qaRoutes);
  await app.register(investorRoutes);
  await app.register(capitalRoutes);
  await app.register(complianceRoutes);
  await app.register(fail2banRoutes);
  await app.register(visitsRoutes);

  return app;
}

async function main() {
  const cfg = loadConfig();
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
    app.log.info(
      `ff-host-api ${releaseTag} built for ${customerId} listening on ${cfg.bindHost}:${cfg.bindPort}`,
    );
  } catch (e) {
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
