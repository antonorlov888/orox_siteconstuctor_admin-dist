import Link from 'next/link';
import { getLocaleBundle } from '@/lib/ui-locale';
import { getBranding } from '@/lib/branding';

// v0.0.97 BUG-07 — custom 404 so unknown URLs render in our chrome instead of
// the browser's chrome-error://. Top-level (admin/src/app/not-found.tsx)
// because Next.js falls through route-group layouts on 404; rendering inside
// (dashboard)/layout.tsx would force an auth redirect for stray URLs typed by
// signed-out users. We render a tiny standalone shell here that picks up the
// same theme tokens from globals.css.
export default async function NotFound() {
  const [{ s }, branding] = await Promise.all([
    getLocaleBundle(),
    getBranding().catch(() => null),
  ]);
  return (
    <main
      className="main"
      style={{ maxWidth: 720, margin: '0 auto', padding: '64px 24px' }}
    >
      <div className="card">
        <p className="dim small" style={{ marginBottom: 4 }}>
          {branding?.product_name ?? s.brand}
        </p>
        <h1 style={{ marginTop: 0 }}>404 · {s.pages.notFoundTitle}</h1>
        <p className="dim">{s.pages.notFoundBody}</p>
        <p style={{ marginTop: 24 }}>
          <Link className="btn" href="/dashboard">
            {s.pages.notFoundBack}
          </Link>
        </p>
      </div>
    </main>
  );
}
