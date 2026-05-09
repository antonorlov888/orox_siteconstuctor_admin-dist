// v0.0.83 — compliance bundle export route.
//
//   GET /sites/:slug/compliance-bundle  → bearer; streams tar.gz
//
// Body Content-Disposition uses the `leaf` directory name + `.tar.gz`
// so the operator's browser saves something like
// `site-demo-2026-05-09T12-34-56-789Z.tar.gz`.

import type { FastifyInstance } from 'fastify';
import { SLUG_RE } from '../config';
import { buildBundle } from '../lib/compliance-bundle';

interface Params { slug: string }

export async function complianceRoutes(app: FastifyInstance) {
  app.get<{ Params: Params }>(
    '/sites/:slug/compliance-bundle',
    async (req, reply) => {
      const { slug } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      let bundle;
      try {
        bundle = await buildBundle(slug);
      } catch (e) {
        const msg = (e as Error).message;
        if (msg === 'site_not_found') { reply.code(404); return { error: msg }; }
        reply.code(500); return { error: msg };
      }

      const stream = bundle.stream();
      stream.on('end', () => { void bundle.cleanup(); });
      stream.on('error', () => { void bundle.cleanup(); });

      reply.header('Content-Type', 'application/gzip');
      reply.header('Content-Disposition', `attachment; filename="${bundle.leaf}.tar.gz"`);
      reply.header('Cache-Control', 'private, no-store');
      return reply.send(stream);
    },
  );
}
