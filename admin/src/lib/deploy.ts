import { prisma } from './db';
import { hostClient } from './host-client';
import { audit } from './audit';
import { requireLicenseForWrite } from './license';
import { SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS, type SiteConfig } from '@/types/blocks';

/**
 * Deploy a SiteConfig to a host.
 *
 * Non-negotiables enforced here:
 *  - Capabilities check: SCHEMA_VERSION must be in host's supported list.
 *  - Per-slug advisory lock inside a Prisma transaction: pg_advisory_xact_lock
 *    held for the duration of the upstream PUT so two concurrent deploys to
 *    the same slug serialize.
 *  - Record the outcome in DeployLog and audit.
 */

export class DeployError extends Error {}

/**
 * F-08 — server-side allowlist for ContactsBlock.map_embed. Any iframe src
 * outside these prefixes is rejected at save/deploy time (defense in depth;
 * the renderer also drops disallowed srcs). Mirrors the allowlist in
 * vms/renderer/src/blocks/sanitize.ts.
 */
const MAP_EMBED_ALLOWED_PREFIXES = [
  'https://www.google.com/maps/embed',
  'https://maps.google.com/maps',
  'https://yandex.com/map-widget/',
  'https://yandex.ru/map-widget/',
  'https://www.openstreetmap.org/export/embed.html',
];

function validateMapEmbeds(config: SiteConfig): void {
  for (const b of config.blocks) {
    if (b.type !== 'contacts') continue;
    const embed = b.map_embed;
    if (!embed) continue;
    if (typeof embed !== 'string' || embed.length > 4096) {
      throw new DeployError(`contacts.map_embed in block ${b.id} is malformed (too long or non-string).`);
    }
    // Extract iframe src — same regex as the renderer's sanitizer.
    const m = /<iframe\b[^>]*\bsrc="([^"]+)"/i.exec(embed);
    if (!m) {
      throw new DeployError(`contacts.map_embed in block ${b.id} must be an <iframe> with a src attribute.`);
    }
    const src = m[1];
    if (!MAP_EMBED_ALLOWED_PREFIXES.some((p) => src.startsWith(p))) {
      throw new DeployError(
        `contacts.map_embed in block ${b.id} uses a disallowed provider. Allowed: Google Maps, Yandex Maps, OpenStreetMap.`
      );
    }
  }
}

export async function deploySite(params: {
  hostId: string;
  actorUserId?: string | null;
  config: SiteConfig;
}): Promise<{ version: number }> {
  const { hostId, actorUserId, config } = params;

  // v0.0.99 — license gate (#3). Deploy is the canonical paid write — every
  // path that reaches a host (PUT site, asset/PDF upload, restore-from-export)
  // funnels through here, so this throw is the backstop even if a caller
  // forgets the route-level gate. LicenseRequiredError propagates up; route
  // handlers catch it and return 402 with the same shape used elsewhere.
  await requireLicenseForWrite();

  if (!(SUPPORTED_SCHEMA_VERSIONS as readonly number[]).includes(config.schema_version)) {
    throw new DeployError(
      `SiteConfig schema_version=${config.schema_version} is not one of admin's SUPPORTED_SCHEMA_VERSIONS=${SUPPORTED_SCHEMA_VERSIONS.join(',')}. Refusing to deploy.`
    );
  }

  // F-08: block any map_embed that isn't a known provider iframe.
  validateMapEmbeds(config);

  const caps = await hostClient.capabilities(hostId);
  if (!caps.supported_schema_versions.includes(config.schema_version)) {
    throw new DeployError(
      `Host does not support schema_version=${config.schema_version} (supports: ${caps.supported_schema_versions.join(',')}). Host needs self-update before this deploy can proceed.`
    );
  }

  // Refresh stored capabilities opportunistically. v0.0.75 — also persist
  // cert telemetry so the dashboard banner can flag expiring certs without
  // a separate poll. Older hosts return undefined for these fields; we
  // leave the columns untouched in that case (don't clobber a known value
  // with null just because one deploy didn't include the data).
  const certUpdate: Record<string, unknown> = {};
  if (caps.cert_expires_at !== undefined) {
    certUpdate.cert_expires_at = caps.cert_expires_at ? new Date(caps.cert_expires_at) : null;
  }
  if (caps.cert_min_days_remaining !== undefined) {
    certUpdate.cert_min_days_remaining = caps.cert_min_days_remaining;
  }
  if (caps.cert_checked_at !== undefined) {
    certUpdate.cert_checked_at = caps.cert_checked_at ? new Date(caps.cert_checked_at) : null;
  }
  await prisma.hostVM.update({
    where: { id: hostId },
    data: {
      supported_schema_versions: caps.supported_schema_versions,
      renderer_version: caps.renderer_version ?? undefined,
      ...certUpdate,
    },
  });

  // Per-slug advisory lock + upstream PUT held inside the same tx.
  // hashtext(slug) fits in an int; pair with a domain tag (1337) so we can't
  // collide with unrelated lock users in the same DB.
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `SELECT pg_advisory_xact_lock(1337, hashtext($1)::int)`,
        config.slug
      );
      const r = await hostClient.putSiteConfig(hostId, config.slug, config);
      await tx.deployLog.create({
        data: {
          host_id: hostId,
          slug: config.slug,
          status: 'success',
          schema_version: SCHEMA_VERSION,
          message: `v${r.version}`,
        },
      });
      return r;
    }, {
      timeout: 120_000, // host-api PUT can take a few seconds under load
    });

    await audit({
      actorUserId,
      action: 'site.deploy',
      targetType: 'site',
      targetId: `${hostId}/${config.slug}`,
      meta: { version: result.version },
    });
    return result;
  } catch (err) {
    const msg = (err as Error).message;
    await prisma.deployLog.create({
      data: {
        host_id: hostId,
        slug: config.slug,
        status: 'failed',
        schema_version: SCHEMA_VERSION,
        message: msg.slice(0, 500),
      },
    });
    await audit({
      actorUserId,
      action: 'site.deploy',
      targetType: 'site',
      targetId: `${hostId}/${config.slug}`,
      meta: { status: 'failed', message: msg.slice(0, 200) },
    });
    throw err;
  }
}

/** Starter SiteConfig returned when a user creates a new site. */
export function defaultSiteConfig(slug: string): SiteConfig {
  const now = new Date().toISOString();
  // Inline to avoid dragging a new import path into this file.
  // Keep in sync with shared/theme-presets.ts -> "Classic Corporate".
  const defaultTheme = {
    preset: 'Classic Corporate',
    colors: {
      primary:    '#0b5fff',
      secondary:  '#0a3a99',
      accent:     '#e8b13c',
      background: '#ffffff',
      surface:    '#f6f8fb',
      text:       '#1f2328',
    },
    fonts: {
      heading_family: '"Source Serif 4", Georgia, "Times New Roman", serif',
      body_family:    '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      google_import:  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Source+Serif+4:wght@600;700&display=swap',
    },
    heading_style: 'mixed' as const,
    radius:        'subtle' as const,
    container:     'default' as const,
  };
  return {
    slug,
    schema_version: SCHEMA_VERSION,
    version: 0,
    created_at: now,
    updated_at: now,
    theme: defaultTheme,
    blocks: [
      {
        id: crypto.randomUUID(),
        type: 'navigation',
        order: 0,
        anchor_id: 'top',
        visible: true,
        style: { padding: 'md' },
        title: slug,
        menu: [],
      },
      {
        id: crypto.randomUUID(),
        type: 'hero',
        order: 1,
        anchor_id: 'hero',
        visible: true,
        style: { padding: 'lg' },
        title: 'Welcome',
      },
      {
        id: crypto.randomUUID(),
        type: 'footer',
        order: 2,
        anchor_id: 'footer',
        visible: true,
        style: { padding: 'md' },
        col1: { heading: '', rich_text: '' },
        col2: { heading: '', rich_text: '' },
        col3: { heading: '', rich_text: '' },
      },
    ],
  };
}
