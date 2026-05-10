// v0.4.1 — shared public-URL resolver for a deployed site.
//
// Originally inlined in admin/src/app/(dashboard)/sites/[host_id]/[slug]/page.tsx
// (Stage 3b BUG C). The sites list page now reuses it to drop a "View live ↗"
// button next to every card, so the logic lives here as a named export.
//
// Rules:
//   1. If the site has a Domain row attached (`host_id` + `slug` match),
//      use `https://<fqdn>/` when `tls=true`, else `http://<fqdn>/`. We
//      pick the oldest domain (first attached) so the URL is stable when
//      multiple are configured.
//   2. If the site is the host's designated default (`HostVM.default_slug`
//      matches this slug), use `http://<host.ip>/` — it serves at root.
//   3. Otherwise fall back to `http://<host.ip>/<slug>/` — the IP-fallback
//      nginx conf (v0.0.9+) routes /<slug>/... to /var/www/<slug>/...
//      The legacy /site/<slug>/ path 301-redirects to /<slug>/ for one
//      release or two, so old bookmarks keep working.

import { prisma } from './db';

export interface SiteUrlHost {
  id: string;
  ip: string;
}

/** Resolve the public URL for a deployed site. Safe to call from any
 *  Server Component — issues a single Prisma query per call. */
export async function resolveSitePublicUrl(host: SiteUrlHost, slug: string): Promise<string> {
  const domain = await prisma.domain.findFirst({
    where: { host_id: host.id, slug },
    orderBy: { created_at: 'asc' },
    select: { fqdn: true, tls: true },
  });
  return buildSitePublicUrl(host, slug, domain);
}

/** Pure helper — useful when the caller already has the domain row in hand
 *  and wants to avoid a second DB round-trip. `domain` may be null. */
export function buildSitePublicUrl(
  host: SiteUrlHost,
  slug: string,
  domain: { fqdn: string; tls: boolean } | null,
): string {
  if (domain) {
    return `${domain.tls ? 'https' : 'http'}://${domain.fqdn}/`;
  }
  // v0.0.9 — slugs live at root on the IP-fallback vhost. The old
  // `/site/<slug>/` path still 301-redirects to `/<slug>/` for one or
  // two releases, but admin always shows the clean form.
  return `http://${host.ip}/${encodeURIComponent(slug)}/`;
}
