"use strict";
// v0.0.85 — fail2ban admin surface.
//
//   GET    /fail2ban/banned        bearer; flat list across known jails
//   POST   /fail2ban/unban         bearer; { ip, jail }
//   POST   /fail2ban/ban           bearer; { ip, jail }
Object.defineProperty(exports, "__esModule", { value: true });
exports.fail2banRoutes = fail2banRoutes;
const fail2ban_1 = require("../lib/fail2ban");
const host_stats_1 = require("../lib/host-stats");
async function fail2banRoutes(app) {
    app.get('/fail2ban/banned', async () => {
        const rows = await (0, fail2ban_1.listBanned)();
        return { banned: rows };
    });
    // v0.0.86 — host stats (disk + RAM + loadavg + uptime). Bearer-only;
    // bundled here rather than its own route file because both ride along
    // with the same operator-page. Path lives outside /fail2ban/* so it
    // doesn't get wrapped in any per-jail context.
    app.get('/host-stats', async () => {
        return (0, host_stats_1.collectHostStats)();
    });
    app.post('/fail2ban/unban', async (req, reply) => {
        const body = (req.body || {});
        const r = await (0, fail2ban_1.unban)(String(body.ip || ''), String(body.jail || ''));
        if (!r.ok) {
            reply.code(400);
            return r;
        }
        return r;
    });
    app.post('/fail2ban/ban', async (req, reply) => {
        const body = (req.body || {});
        const r = await (0, fail2ban_1.ban)(String(body.ip || ''), String(body.jail || ''));
        if (!r.ok) {
            reply.code(400);
            return r;
        }
        return r;
    });
}
//# sourceMappingURL=fail2ban.js.map