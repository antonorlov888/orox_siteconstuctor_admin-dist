import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../config';
import { SUPPORTED_SCHEMA_VERSIONS } from '../types/blocks';

export async function capabilitiesRoutes(app: FastifyInstance) {
  app.get('/capabilities', async () => {
    const cfg = loadConfig();
    return {
      renderer_version: cfg.rendererVersion,
      // Both v1 and v2 are accepted. v1 configs render with DEFAULT_THEME.
      supported_schema_versions: [...SUPPORTED_SCHEMA_VERSIONS],
    };
  });
}
