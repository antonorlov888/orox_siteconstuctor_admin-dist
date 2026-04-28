import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getBranding } from '@/lib/branding';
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
      <body>{children}</body>
    </html>
  );
}
