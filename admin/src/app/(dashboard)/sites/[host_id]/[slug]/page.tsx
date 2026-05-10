import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { prisma } from '@/lib/db';
import { hostClient, HostApiError } from '@/lib/host-client';
import { resolveSitePublicUrl } from '@/lib/site-url';
import { getLocaleBundle } from '@/lib/ui-locale';
import SiteEditor from './SiteEditor';
import MakeDefaultButton from './MakeDefaultButton';

export const dynamic = 'force-dynamic';

export default async function SiteEditorPage({
  params,
}: {
  params: Promise<{ host_id: string; slug: string }>;
}) {
  const { host_id, slug } = await params;
  // Guard against pathological URLs like /sites/<host>/undefined —
  // redirect back to the list instead of rendering "vm1 / undefined" with
  // a stacktrace. Valid slugs match [a-z0-9-]{2,50}.
  if (!/^[a-z0-9-]{2,50}$/.test(slug)) {
    redirect('/sites');
  }
  const host = await prisma.hostVM.findUnique({ where: { id: host_id } });
  if (!host) notFound();

  // Stage 3b BUG C: find a public URL the "View live" button can deep-link
  // to. Prefer the attached domain (HTTPS once certbot has run); fall back
  // to the host's bare IP + /site/<slug>/ which the IP-fallback nginx
  // conf now routes (see bootstrap.sh step_nginx_ip_fallback, BUG D).
  // v0.4.1 — logic extracted to lib/site-url.ts so the sites-list page can
  // reuse it for the per-card "View live" button.
  const publicUrl = await resolveSitePublicUrl(host, slug);
  const { s, locale } = await getLocaleBundle();

  let config;
  let error: string | null = null;
  try {
    config = await hostClient.getSiteConfig(host_id, slug);
  } catch (err) {
    error =
      err instanceof HostApiError
        ? (err.status === 404
            ? `Site '${slug}' not found on host ${host.label}. It may have been deleted.`
            : `host-api ${err.status}: ${err.body.slice(0, 200)}`)
        : (err as Error).message;
  }

  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>
          {host.label} / <span className="mono">{slug}</span>
        </h1>
        <div className="spacer" />
        <MakeDefaultButton hostId={host_id} slug={slug} strings={s.pages} />
        <a
          className="btn secondary"
          href={`/api/sites/${host_id}/${encodeURIComponent(slug)}/export`}
          title={s.pages.siteEditorExportTitle}
        >
          {s.pages.siteEditorExportOrxsite}
        </a>
        <a
          className="btn secondary"
          href={`/sites/${host_id}/${encodeURIComponent(slug)}/deploy`}
        >
          {s.pages.siteEditorDeployLog}
        </a>
      </div>
      {error ? (
        <div className="card">
          <p className="error">{s.pages.siteEditorCouldNotLoad}</p>
          <pre className="small">{error}</pre>
          <div className="row" style={{ marginTop: 12, gap: 8 }}>
            <Link className="btn secondary" href="/sites">{s.pages.siteEditorBackToSites}</Link>
            <Link className="btn" href="/sites/new">{s.pages.siteEditorCreateNewSite}</Link>
          </div>
        </div>
      ) : (
        <SiteEditor
          hostId={host_id}
          slug={slug}
          initial={config!}
          publicUrl={publicUrl}
          siteStrings={s.sites}
          blockEditorStrings={s.blockEditor}
          pageStrings={s.pages}
          uiLocale={locale}
          httpWarning={s.pages.siteHttpWarning}
          httpWarningCta={s.pages.siteHttpWarningCta}
        />
      )}
    </>
  );
}
