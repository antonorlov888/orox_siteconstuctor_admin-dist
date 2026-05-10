'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

const MIN_PASSWORD_LEN = 12;

export default function PasswordForm({ strings }: { strings: Strings }) {
  const s = strings;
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
      setErr(s.settingsPasswordErrShortTpl.replace('{min}', String(MIN_PASSWORD_LEN)));
      return;
    }
    if (pw1 !== pw2) {
      setErr(s.settingsPasswordErrMismatch);
      return;
    }
    if (pw1 === cur) {
      setErr(s.settingsPasswordErrSame);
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
            setErr(s.settingsPasswordErrCurrent);
            break;
          case 'new_password_must_differ':
            setErr(s.settingsPasswordErrSame);
            break;
          default:
            setErr(j.error ?? `HTTP ${r.status}`);
        }
        return;
      }
      setOk(s.settingsPasswordOk);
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
        <span>{s.settingsPasswordCurrentField}</span>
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
        <span>{s.settingsPasswordNewFieldTpl.replace('{min}', String(MIN_PASSWORD_LEN))}</span>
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
        <span>{s.settingsPasswordConfirmField}</span>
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
        {busy ? s.settingsPasswordSubmittingBtn : s.settingsPasswordSubmitBtn}
      </button>
    </form>
  );
}
