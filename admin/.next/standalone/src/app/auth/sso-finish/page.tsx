'use client';

/**
 * v0.0.35 — SSO finishing page.
 *
 * The IdP path lands here with a one-shot signed token. We immediately
 * call NextAuth signIn('sso-finish', { token }) which issues a real
 * NextAuth JWT cookie and redirects to the user's destination.
 */
import { Suspense, useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useSearchParams, useRouter } from 'next/navigation';

export default function SsoFinishPage() {
  return (
    <Suspense fallback={<main style={{ padding: 32 }}>Loading…</main>}>
      <SsoFinish />
    </Suspense>
  );
}

function SsoFinish() {
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = params.get('t');
    const next = params.get('next') ?? '/';
    if (!token) {
      setError('Missing SSO token. Try the sign-in page again.');
      return;
    }
    void signIn('sso-finish', { token, redirect: false }).then((res) => {
      if (res?.error) {
        setError(res.error);
        return;
      }
      router.replace(next);
    });
  }, [params, router]);

  return (
    <main style={{ padding: 32, fontFamily: 'system-ui' }}>
      {error ? (
        <>
          <h1>SSO sign-in failed</h1>
          <p style={{ color: 'crimson' }}>{error}</p>
          <p>
            <a href="/login">← back to sign-in</a>
          </p>
        </>
      ) : (
        <>
          <h1>Signing you in…</h1>
          <p>Verifying your IdP assertion. You will be redirected shortly.</p>
        </>
      )}
    </main>
  );
}
