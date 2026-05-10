import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../config';
import { SUPPORTED_SCHEMA_VERSIONS } from '../types/blocks';
import { readCertExpiry } from '../lib/cert-state';

export async function capabilitiesRoutes(app: FastifyInstance) {
  app.get('/capabilities', async () => {
    const cfg = loadConfig();
    // v0.0.75 — surface the soonest cert expiry so admin can banner before
    // the cert dies. ff-cert-check writes /var/lib/ff-host/cert_expiry.json
    // daily; missing file = "no signal" (admin treats null as "unknown").
    const cert = readCertExpiry();
    return {
      renderer_version: cfg.rendererVersion,
      // Both v1 and v2 are accepted. v1 configs render with DEFAULT_THEME.
      supported_schema_versions: [...SUPPORTED_SCHEMA_VERSIONS],
      cert_expires_at: cert?.soonest_expires_at ?? null,
      cert_min_days_remaining: cert?.min_days_remaining ?? null,
      cert_checked_at: cert?.checked_at ?? null,
    };
  });
}
