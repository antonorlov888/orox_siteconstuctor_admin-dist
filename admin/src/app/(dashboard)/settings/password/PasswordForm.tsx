'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const MIN_PASSWORD_LEN = 12;

export default function PasswordForm() {
  const router = useRouter();
  const [cur, setCur] = useState('');
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setOk(null);
    if (pw1.length < MIN_PASSWORD_LEN) {
      setErr(`New password must be at least ${MIN_PASSWORD_LEN} characters.`);
      return;
    }
    if (pw1 !== pw2) {
      setErr('New passwords do not match.');
      return;
    }
    if (pw1 === cur) {
      setErr('New password must differ from the current one.');
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/auth/password', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          current_password: cur,
          new_password: pw1,
        }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        switch (j.error) {
          case 'current_password_wrong':
            setErr('Current password is incorrect.');
            break;
          case 'new_password_must_differ':
            setErr('New password must differ from the current one.');
            break;
          default:
            setErr(j.error ?? `HTTP ${r.status}`);
        }
        return;
      }
      setOk('Password updated.');
      setCur('');
      setPw1('');
      setPw2('');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card" style={{ maxWidth: 480 }}>
      <label>
        <span>Current password</span>
        <input
          className="input"
          type="password"
          autoComplete="current-password"
          required
          value={cur}
          onChange={(e) => setCur(e.target.value)}
          disabled={busy}
        />
      </label>
      <label>
        <span>New password (min {MIN_PASSWORD_LEN} chars)</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LEN}
          value={pw1}
          onChange={(e) => setPw1(e.target.value)}
          disabled={busy}
        />
      </label>
      <label>
        <span>Confirm new password</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LEN}
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
          disabled={busy}
        />
      </label>
      {err && <p className="error small">{err}</p>}
      {ok && <p className="small" style={{ color: '#16a34a' }}>{ok}</p>}
      <button className="btn" disabled={busy}>
        {busy ? 'Updating…' : 'Change password'}
      </button>
    </form>
  );
}
