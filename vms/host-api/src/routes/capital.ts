// v0.0.82 — capital tracker per-LP row reader.
//
// GET /sites/:slug/capital/me
//   Reads the investor session cookie, then returns ONLY the row whose
//   `investor_email` matches the authenticated email. 401 if no cookie,
//   404 if no matching row, 200 with `{ row, currency, show_nav_history }`
//   otherwise. The row never leaks to anyone other than the LP it belongs to.

import type { FastifyInstance } from 'fastify';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SLUG_RE, loadConfig } from '../config';
import { verifySession } from '../lib/investor-token';

interface SlugParams { slug: string }

interface ConfigRow {
  investor_email?: string;
  committed?: number;
  called?: number;
  distributed?: number;
  nav?: number;
  last_updated?: string;
  nav_history?: Array<{ ts?: string; nav?: number }>;
}
interface ConfigCapital {
  type?: string;
  visible?: boolean;
  heading?: unknown;
  currency?: string;
  show_nav_history?: boolean;
  rows?: ConfigRow[];
}
interface ConfigJson {
  blocks?: ConfigCapital[];
}

function readCookie(req: { headers: { cookie?: string } }, slug: string): string | undefined {
  const raw = (req.headers.cookie || '') as string;
  if (!raw) return undefined;
  const want = `ff_inv_${slug}=`;
  for (const piece of raw.split(';')) {
    const t = piece.trim();
    if (t.startsWith(want)) return t.slice(want.length);
  }
  return undefined;
}

function readCapitalBlock(slug: string): ConfigCapital | null {
  const cfg = loadConfig();
  const p = path.join(cfg.sitesDir, slug, 'config.json');
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8')) as ConfigJson;
    for (const b of data.blocks ?? []) {
      if (b.type === 'capital' && b.visible !== false) return b;
    }
  } catch { /* fall through */ }
  return null;
}

export async function capitalRoutes(app: FastifyInstance) {
  app.get<{ Params: SlugParams }>(
    '/sites/:slug/capital/me',
    async (req, reply) => {
      const { slug } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }

      const t = readCookie(req, slug);
      if (!t) { reply.code(401); return { error: 'no_session' }; }
      const v = verifySession(t, { slug });
      if (!v.ok) { reply.code(401); return { error: `session_${v.error}` }; }

      const block = readCapitalBlock(slug);
      if (!block) { reply.code(404); return { error: 'no_capital_block' }; }

      const me = (v.claims.email || '').toLowerCase();
      const row = (block.rows ?? []).find(
        (r) => (r.investor_email || '').toLowerCase() === me,
      );
      if (!row) { reply.code(404); return { error: 'no_row_for_investor' }; }

      // Pass through only the row that matches; never leak the full list.
      // Coerce nav_history to a clean shape so a hand-edited config can't
      // smuggle weird types into the public response.
      const navHistory = block.show_nav_history && Array.isArray(row.nav_history)
        ? row.nav_history
            .filter((p) => typeof p?.ts === 'string' && typeof p?.nav === 'number')
            .map((p) => ({ ts: p.ts as string, nav: p.nav as number }))
        : undefined;

      reply.header('Cache-Control', 'private, no-store');
      return {
        currency: typeof block.currency === 'string' ? block.currency : 'USD',
        show_nav_history: block.show_nav_history === true,
        row: {
          committed: typeof row.committed === 'number' ? row.committed : 0,
          called: typeof row.called === 'number' ? row.called : 0,
          distributed: typeof row.distributed === 'number' ? row.distributed : 0,
          nav: typeof row.nav === 'number' ? row.nav : 0,
          last_updated: typeof row.last_updated === 'string' ? row.last_updated : undefined,
          nav_history: navHistory,
        },
      };
    },
  );
}
