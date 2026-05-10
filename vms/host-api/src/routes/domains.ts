import type { FastifyInstance } from 'fastify';
import { SLUG_RE } from '../config';
import { isValidDomain, nginxReload, nginxTest, removeSiteConf, writeSiteConf } from '../lib/nginx';
import { runCertbot } from '../lib/certbot';

interface DomainAttachBody { domain: string }
interface SlugParam { slug: string }

export async function domainsRoutes(app: FastifyInstance) {
  // Attach a domain to a site: write nginx conf, reload, then run certbot.
  app.post<{ Params: SlugParam; Body: DomainAttachBody }>(
    '/sites/:slug/domains',
    async (req, reply) => {
      const { slug } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      const domain = (req.body?.domain || '').trim().toLowerCase();
      if (!isValidDomain(domain)) { reply.code(400); return { error: 'invalid_domain' }; }

      try {
        await writeSiteConf(slug, domain);
      } catch (e) {
        reply.code(500);
        return { error: 'nginx_conf_write_failed', detail: (e as Error).message };
      }

      const test = await nginxTest();
      if (!test.ok) {
        reply.code(500);
        return { error: 'nginx_test_failed', stderr: test.stderr.slice(-2000) };
      }

      const reload = await nginxReload();
      if (!reload.ok) {
        reply.code(500);
        return { error: 'nginx_reload_failed', stderr: reload.stderr.slice(-2000) };
      }

      // Admin is responsible for DNS preflight. We just run certbot here.
      const cb = await runCertbot(domain);
      if (!cb.ok) {
        reply.code(500);
        return { error: 'certbot_failed', code: cb.code, stderr: cb.stderr.slice(-2000) };
      }

      // certbot --nginx edits nginx config in-place and reloads. Run our reload again for safety.
      await nginxReload();

      return { ok: true, domain };
    },
  );

  app.delete<{ Params: SlugParam }>(
    '/sites/:slug/domains',
    async (req, reply) => {
      const { slug } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      await removeSiteConf(slug);
      const reload = await nginxReload();
      if (!reload.ok) {
        reply.code(500);
        return { error: 'nginx_reload_failed', stderr: reload.stderr.slice(-2000) };
      }
      return { ok: true };
    },
  );
}
