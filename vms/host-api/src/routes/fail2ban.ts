// v0.0.85 — fail2ban admin surface.
//
//   GET    /fail2ban/banned        bearer; flat list across known jails
//   POST   /fail2ban/unban         bearer; { ip, jail }
//   POST   /fail2ban/ban           bearer; { ip, jail }

import type { FastifyInstance } from 'fastify';
import {
  listBanned,
  unban,
  ban,
  listJailCounters,
  recentBanEvents,
} from '../lib/fail2ban';
import { collectHostStats } from '../lib/host-stats';
import { buildVisitorSummary } from '../lib/host-visitors';

interface BanBody { ip?: string; jail?: string }

export async function fail2banRoutes(app: FastifyInstance) {
  app.get('/fail2ban/banned', async () => {
    // v0.0.127 — extended response: existing `banned` array preserved for
    // back-compat with admins still on the v0.0.85 contract; new `jails`
    // array carries per-jail history counters (Total banned / Currently
    // failed) so the panel can show automatic-ban activity that has
    // already expired out of the live ban list.
    const [rows, counters] = await Promise.all([
      listBanned(),
      listJailCounters(),
    ]);
    return { banned: rows, jails: counters };
  });

  // v0.0.127 — recent ban/unban events from /var/log/fail2ban.log.
  // Bearer-gated; bounded read of the tail of the log file so it never
  // OOMs the host-api on a long-uptime VM.
  app.get<{ Querystring: { limit?: string } }>(
    '/fail2ban/events',
    async (req) => {
      const lim = Number(req.query.limit ?? 100);
      const limit = Number.isFinite(lim) && lim >= 1 && lim <= 500 ? lim : 100;
      const events = await recentBanEvents(limit);
      return { events };
    },
  );

  // v0.0.86 — host stats (disk + RAM + loadavg + uptime). Bearer-only;
  // bundled here rather than its own route file because both ride along
  // with the same operator-page. Path lives outside /fail2ban/* so it
  // doesn't get wrapped in any per-jail context.
  app.get('/host-stats', async () => {
    return collectHostStats();
  });

  // v0.0.127 — host-wide visitor analytics summary for the host detail
  // page. Aggregates the visitor jsonl + audit log across every site
  // on this host into one payload. Read-only; bearer-protected via the
  // global auth plugin.
  app.get('/host-visitors-summary', async () => {
    return buildVisitorSummary();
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
