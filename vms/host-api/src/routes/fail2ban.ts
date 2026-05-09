// v0.0.85 — fail2ban admin surface.
//
//   GET    /fail2ban/banned        bearer; flat list across known jails
//   POST   /fail2ban/unban         bearer; { ip, jail }
//   POST   /fail2ban/ban           bearer; { ip, jail }

import type { FastifyInstance } from 'fastify';
import { listBanned, unban, ban } from '../lib/fail2ban';
import { collectHostStats } from '../lib/host-stats';

interface BanBody { ip?: string; jail?: string }

export async function fail2banRoutes(app: FastifyInstance) {
  app.get('/fail2ban/banned', async () => {
    const rows = await listBanned();
    return { banned: rows };
  });

  // v0.0.86 — host stats (disk + RAM + loadavg + uptime). Bearer-only;
  // bundled here rather than its own route file because both ride along
  // with the same operator-page. Path lives outside /fail2ban/* so it
  // doesn't get wrapped in any per-jail context.
  app.get('/host-stats', async () => {
    return collectHostStats();
  });

  app.post<{ Body: BanBody }>(
    '/fail2ban/unban',
    async (req, reply) => {
      const body = (req.body || {}) as BanBody;
      const r = await unban(String(body.ip || ''), String(body.jail || ''));
      if (!r.ok) { reply.code(400); return r; }
      return r;
    },
  );

  app.post<{ Body: BanBody }>(
    '/fail2ban/ban',
    async (req, reply) => {
      const body = (req.body || {}) as BanBody;
      const r = await ban(String(body.ip || ''), String(body.jail || ''));
      if (!r.ok) { reply.code(400); return r; }
      return r;
    },
  );
}
