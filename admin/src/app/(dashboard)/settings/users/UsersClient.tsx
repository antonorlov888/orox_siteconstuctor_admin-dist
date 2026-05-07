'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale/types';

interface UserRow {
  id: string;
  email: string;
  role: string;
  created_at: string;
  locked: boolean;
}

interface Props {
  initialUsers: UserRow[];
  currentUserId: string;
  maxAdminUsers: number | null;
  licenseKind: string;
  strings: UIStrings['users'];
}

// Keep in sync with admin/scripts/add-admin.ts and /api/admin/users.
const MIN_PASSWORD_LEN = 12;

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

export default function UsersClient({
  initialUsers,
  currentUserId,
  maxAdminUsers,
  licenseKind,
  strings,
}: Props) {
  const router = useRouter();
  const [users, setUsers] = useState<UserRow[]>(initialUsers);
  const [email, setEmail] = useState('');
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const atCap = maxAdminUsers !== null && users.length >= maxAdminUsers;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setNote(null);
    if (pw1.length < MIN_PASSWORD_LEN) {
      setErr(strings.errPasswordMin);
      return;
    }
    if (pw1 !== pw2) {
      setErr(strings.errPasswordMismatch);
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password: pw1 }),
      });
      const j = (await r.json()) as {
        error?: string;
        detail?: string;
        user?: UserRow;
      };
      if (!r.ok || !j.user) {
        setErr(j.detail ?? j.error ?? strings.errCreate);
        return;
      }
      setUsers((xs) => [...xs, { ...j.user!, locked: false }]);
      setEmail('');
      setPw1('');
      setPw2('');
      setNote(interpolate(strings.noteCreated, { email: j.user.email }));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, addr: string) {
    if (!confirm(interpolate(strings.deleteConfirm, { email: addr }))) return;
    setErr(null);
    setNote(null);
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
      const j = (await r.json()) as { error?: string; ok?: boolean };
      if (!r.ok || !j.ok) {
        setErr(j.error ?? strings.errDelete);
        return;
      }
      setUsers((xs) => xs.filter((u) => u.id !== id));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  // v0.0.51 — emergency 2FA reset for a user who lost both their
  // authenticator device AND their recovery codes. Without this,
  // the only path back is direct DB surgery. Use sparingly; every
  // call is audited as user.reset_2fa.
  async function reset2fa(id: string, addr: string) {
    if (!confirm(`Reset 2FA for ${addr}?\n\nUse only when the user has lost their authenticator device AND their recovery codes. They will be able to sign in with email + password and re-enroll 2FA on their own from /settings/twofa.\n\nThis is audited.`)) return;
    setErr(null);
    setNote(null);
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/users/${id}/reset-2fa`, { method: 'POST' });
      const j = (await r.json()) as { ok?: boolean; was_enrolled?: boolean; error?: string; detail?: string };
      if (!r.ok || !j.ok) {
        setErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setNote(
        j.was_enrolled
          ? `Reset 2FA for ${addr}. They can sign in with password only and re-enroll.`
          : `${addr} had no 2FA configured. No-op.`,
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card" style={{ maxWidth: 720 }}>
        <p className="small">
          <strong>{strings.seatsInUse}:</strong> {users.length}
          {maxAdminUsers !== null ? ` / ${maxAdminUsers}` : ` (${strings.seatsUnlimited})`}
          {' '}({strings.licenseLabel} <code>{licenseKind}</code>)
        </p>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
          <thead>
            <tr style={{ textAlign: 'left' }}>
              <th style={{ padding: '6px 4px' }}>{strings.colEmail}</th>
              <th style={{ padding: '6px 4px' }}>{strings.colRole}</th>
              <th style={{ padding: '6px 4px' }}>{strings.colCreated}</th>
              <th style={{ padding: '6px 4px' }}>{strings.colStatus}</th>
              <th style={{ padding: '6px 4px' }}></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const self = u.id === currentUserId;
              return (
                <tr key={u.id} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '6px 4px' }}>
                    {u.email} {self && <span className="dim small">{strings.you}</span>}
                  </td>
                  <td style={{ padding: '6px 4px' }}>{u.role}</td>
                  <td style={{ padding: '6px 4px' }} className="small dim">
                    {new Date(u.created_at).toISOString().slice(0, 10)}
                  </td>
                  <td style={{ padding: '6px 4px' }}>
                    {u.locked ? (
                      <span style={{ color: '#a16207' }}>{strings.statusLocked}</span>
                    ) : (
                      <span style={{ color: '#16a34a' }}>{strings.statusActive}</span>
                    )}
                  </td>
                  <td style={{ padding: '6px 4px', textAlign: 'right' }}>
                    <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => reset2fa(u.id, u.email)}
                        disabled={busy}
                        title="Wipe this user's 2FA setting (use when they have lost their authenticator device AND recovery codes)."
                      >
                        Reset 2FA
                      </button>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => remove(u.id, u.email)}
                        disabled={busy || self}
                        title={self ? strings.titleSelf : strings.titleDelete}
                      >
                        {strings.delete}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ maxWidth: 720, marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>{strings.addTitle}</h2>
        {atCap && (
          <p style={{ color: '#a16207' }} className="small">
            {strings.capReached}
          </p>
        )}
        <form onSubmit={create}>
          <label className="small" htmlFor="email">{strings.fieldEmail}</label>
          <input
            id="email"
            type="email"
            autoComplete="off"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy || atCap}
            style={{ width: '100%', marginBottom: 8 }}
          />
          <label className="small" htmlFor="pw1">{strings.fieldPassword}</label>
          <input
            id="pw1"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LEN}
            value={pw1}
            onChange={(e) => setPw1(e.target.value)}
            disabled={busy || atCap}
            style={{ width: '100%', marginBottom: 8 }}
          />
          <label className="small" htmlFor="pw2">{strings.fieldConfirm}</label>
          <input
            id="pw2"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LEN}
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
            disabled={busy || atCap}
            style={{ width: '100%', marginBottom: 12 }}
          />
          {err && <p style={{ color: '#dc2626' }} className="small">{err}</p>}
          {note && <p style={{ color: '#16a34a' }} className="small">{note}</p>}
          <button className="btn" type="submit" disabled={busy || atCap}>
            {busy ? strings.creating : strings.create}
          </button>
        </form>
      </div>
    </>
  );
}
