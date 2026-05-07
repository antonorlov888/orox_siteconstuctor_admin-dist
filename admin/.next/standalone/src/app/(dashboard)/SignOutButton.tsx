'use client';

import { signOut } from 'next-auth/react';
import { useState } from 'react';

export default function SignOutButton({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn secondary small"
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void signOut({ callbackUrl: '/login' });
      }}
    >
      {label}
    </button>
  );
}
