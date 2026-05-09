/**
 * v0.0.14 — operator-editable branding. Pulled by the dashboard layout
 * and the login page to apply white-label product name + accent colour.
 *
 * Storage: single-row `AppSettings` table (id=1). We upsert on read so an
 * unseeded database still behaves — the migration also seeds id=1 on
 * first apply, so normally the upsert is a no-op.
 */

import { prisma } from './db';

export interface Branding {
  product_name: string;
  primary_color: string;
  login_tagline: string | null;
  favicon_data_uri: string | null;
}

const DEFAULT_BRANDING: Branding = {
  product_name: 'SPV Admin',
  primary_color: '#0b5fff',
  login_tagline: null,
  favicon_data_uri: null,
};

export async function getBranding(): Promise<Branding> {
  try {
    const row = await prisma.appSettings.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1, updated_at: new Date() },
      select: {
        product_name: true,
        primary_color: true,
        login_tagline: true,
        favicon_data_uri: true,
      },
    });
    return row;
  } catch {
    // If the table doesn't exist yet (migration pending) or DB is
    // unreachable, fall back to defaults so we never fail-render.
    return DEFAULT_BRANDING;
  }
}
