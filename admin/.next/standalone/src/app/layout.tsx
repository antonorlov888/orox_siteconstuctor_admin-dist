import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getBranding } from '@/lib/branding';
import { RELEASE_CUSTOMER_ID, RELEASE_TAG } from '@/lib/version';
import './globals.css';

// v0.0.48 — favicon. Branding.favicon_data_uri (operator-uploaded data URI)
// wins; static /favicon.svg is the default the installer ships in admin/public.
export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding().catch(() => null);
  const iconHref = branding?.favicon_data_uri ?? '/favicon.svg';
  return {
    title: branding?.product_name ?? 'SPV Admin',
    description: 'SPV website constructor admin control plane',
    icons: { icon: iconHref, shortcut: iconHref, apple: iconHref },
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* v0.1.0 (Plan C) — invisible per-customer build tag.
            Surfaces in `view-source:` so a leaked screenshot of a tab the
            attacker forgot to close still identifies the build. The
            X-Build-Tag response header on PDF streams is the runtime
            equivalent. */}
        <meta name="ff-build-tag" content={`${RELEASE_TAG}/${RELEASE_CUSTOMER_ID}`} />
      </head>
      <body data-ff-build={`${RELEASE_TAG}/${RELEASE_CUSTOMER_ID}`}>
        {children}
      </body>
    </html>
  );
}
