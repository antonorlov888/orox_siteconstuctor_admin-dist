'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale/types';
import ConfirmDialog from '@/components/ConfirmDialog';

interface UserRow {
  id: string;
  email: string;
  role: string;
  created_at: string;
  locked: boolean;
}

type AssignableRole = 'admin' | 'operator';

interface Props {
  initialUsers: UserRow[];
  currentUserId: string;
  maxAdminUsers: number | null;
  licenseKind: string;
  strings: UIStrings['users'];
  // v0.0.98 — confirm-dialog copy passed from the server component so the
  // Russian operator doesn't see English bodies inside dialogs.
  pageStrings?: Pick<
    UIStrings['pages'],
    | 'confirmCancel'
    | 'confirmResetTwofaBtn'
    | 'confirmResetTwofaTitleTpl'
    | 'confirmResetTwofaBody'
    | 'confirmResetTwofaConfirm'
    | 'confirmDeleteUserBody'
  >;
}

const MIN_PASSWORD_LEN = 12;

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

type RowActionKind = 'delete' | 'reset2fa';

interface RowActionState {
  kind: RowActionKind;
  userId: string;
  email: string;
}

export default function UsersClient({
  initialUsers,
  currentUserId,
  maxAdminUsers,
  licenseKind,
  strings,
  pageStrings,
}: Props) {
  // English defaults so the component still renders if a server caller forgets
  // to thread pageStrings through. Production callers should always pass it.
  const ps = pageStrings ?? {
    confirmCancel: 'Cancel',
    confirmResetTwofaBtn: 'Reset 2FA',
    confirmResetTwofaTitleTpl: 'Reset 2FA for {email}?',
    confirmResetTwofaBody:
      'Use only when the user has lost their authenticator device AND their recovery codes. ' +
      'After reset they can sign in with email + password and re-enroll 2FA on their own from /settings/twofa. ' +
      'This action is audited.',
    confirmResetTwofaConfirm: 'Reset 2FA',
    confirmDeleteUserBody:
      'This permanently removes the user from the admin. They will no longer be able to sign in, ' +
      'and their audit history is preserved but de-associated. This cannot be undone.',
  };
  const router = useRouter();
  const [users, setUsers] = useState<UserRow[]>(initialUsers);

  // BUG-05/06: Create-form state is now fully isolated from row actions.
  // Pre-v0.0.96 a single shared `busy` and `note` were mutated by both
  // create AND delete/reset2fa, causing the create form to look stuck
  // and reset-2fa success messages to appear inside the create card.
  const [email, setEmail] = useState('');
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [createRole, setCreateRole] = useState<AssignableRole>('admin');
  const [createBusy, setCreateBusy] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [createNote, setCreateNote] = useState<string | null>(null);

  // Row-level transient state — keyed by user id so per-row spinners and
  // status messages stay scoped to their own row.
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rowNote, setRowNote] = useState<{ id: string; text: string; kind: 'ok' | 'err' } | null>(null);

  // Confirm dialog state for the destructive row actions (BUG-02, BUG-04).
  const [pending, setPending] = useState<RowActionState | null>(null);

  const atCap = maxAdminUsers !== null && users.length >= maxAdminUsers;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreateErr(null);
    setCreateNote(null);
    if (pw1.length < MIN_PASSWORD_LEN) {
      setCreateErr(strings.errPasswordMin);
      return;
    }
    if (pw1 !== pw2) {
      setCreateErr(strings.errPasswordMismatch);
      return;
    }
    setCreateBusy(true);
    try {
      const r = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password: pw1,
          role: createRole,
        }),
      });
      const j = (await r.json()) as {
        error?: string;
        detail?: string;
        user?: UserRow;
      };
      if (!r.ok || !j.user) {
        setCreateErr(j.detail ?? j.error ?? strings.errCreate);
        return;
      }
      setUsers((xs) => [...xs, { ...j.user!, locked: false }]);
      setEmail('');
      setPw1('');
      setPw2('');
      setCreateNote(interpolate(strings.noteCreated, { email: j.user.email }));
      router.refresh();
    } finally {
      setCreateBusy(false);
    }
  }

  async function performDelete(id: string) {
    setRowBusyId(id);
    setRowNote(null);
    try {
      const r = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
      const j = (await r.json()) as { error?: string; ok?: boolean };
      if (!r.ok || !j.ok) {
        setRowNote({ id, text: j.error ?? strings.errDelete, kind: 'err' });
        return;
      }
      setUsers((xs) => xs.filter((u) => u.id !== id));
      router.refresh();
    } finally {
      setRowBusyId(null);
      setPending(null);
    }
  }

  async function changeRole(id: string, addr: string, nextRole: AssignableRole) {
    setRowBusyId(id);
    setRowNote(null);
    try {
      const r = await fetch(`/api/admin/users/${id}/role`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      const j = (await r.json()) as { ok?: boolean; error?: string; detail?: string; role?: string };
      if (!r.ok || !j.ok) {
        setRowNote({
          id,
          text: j.detail ?? j.error ?? strings.roleChangeError,
          kind: 'err',
        });
        return;
      }
      setUsers((xs) => xs.map((u) => (u.id === id ? { ...u, role: j.role ?? nextRole } : u)));
      setRowNote({ id, text: `${strings.roleChangeOk}: ${addr} → ${nextRole}`, kind: 'ok' });
      router.refresh();
    } finally {
      setRowBusyId(null);
    }
  }

  async function performReset2fa(id: string, addr: string) {
    setRowBusyId(id);
    setRowNote(null);
    try {
      const r = await fetch(`/api/admin/users/${id}/reset-2fa`, { method: 'POST' });
      const j = (await r.json()) as {
        ok?: boolean;
        was_enrolled?: boolean;
        error?: string;
        detail?: string;
      };
      if (!r.ok || !j.ok) {
        setRowNote({ id, text: j.detail ?? j.error ?? `HTTP ${r.status}`, kind: 'err' });
        return;
      }
      setRowNote({
        id,
        text: j.was_enrolled
          ? `Reset 2FA for ${addr}. They can sign in with password only and re-enroll.`
          : `${addr} had no 2FA configured. No-op.`,
        kind: 'ok',
      });
      router.refresh();
    } finally {
      setRowBusyId(null);
      setPending(null);
    }
  }

  function dispatchPending() {
    if (!pending) return;
    if (pending.kind === 'delete') {
      performDelete(pending.userId);
    } else {
      performReset2fa(pending.userId, pending.email);
    }
  }

  const dialogProps = pending
    ? pending.kind === 'delete'
      ? {
          title: interpolate(strings.deleteConfirm, { email: pending.email }),
          body: ps.confirmDeleteUserBody,
          confirmLabel: strings.delete,
        }
      : {
          title: interpolate(ps.confirmResetTwofaTitleTpl, { email: pending.email }),
          body: ps.confirmResetTwofaBody,
          confirmLabel: ps.confirmResetTwofaConfirm,
        }
    : null;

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
              const rowBusy = rowBusyId === u.id;
              const rowMsg = rowNote && rowNote.id === u.id ? rowNote : null;
              return (
                <tr key={u.id} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '6px 4px' }}>
                    {u.email} {self && <span className="dim small">{strings.you}</span>}
                    {rowMsg && (
                      <div
                        className="small"
                        style={{ color: rowMsg.kind === 'ok' ? '#16a34a' : '#dc2626', marginTop: 4 }}
                      >
                        {rowMsg.text}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '6px 4px' }}>
                    {u.role === 'superadmin' ? (
                      <select
                        className="input small"
                        value={u.role}
                        title={strings.rolePromoteSuperadminTitle}
                        disabled={rowBusy}
                        onChange={(e) => {
                          const next = e.target.value as AssignableRole | 'superadmin';
                          if (next === 'superadmin') return; // no-op
                          void changeRole(u.id, u.email, next);
                        }}
                      >
                        <option value="superadmin">{strings.roleSuperadminLabel}</option>
                        <option value="admin">{strings.roleAdminLabel}</option>
                        <option value="operator">{strings.roleOperatorLabel}</option>
                      </select>
                    ) : (
                      <select
                        className="input small"
                        value={u.role}
                        title={strings.roleColumnHelp}
                        disabled={rowBusy}
                        onChange={(e) => {
                          const next = e.target.value as AssignableRole;
                          void changeRole(u.id, u.email, next);
                        }}
                      >
                        <option value="admin">{strings.roleAdminLabel}</option>
                        <option value="operator">{strings.roleOperatorLabel}</option>
                      </select>
                    )}
                  </td>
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
                      <Link
                        href={`/settings/users/${u.id}/grants`}
                        className="btn secondary small"
                        title={strings.grantsLinkTitle}
                      >
                        {strings.grantsLink}
                      </Link>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => setPending({ kind: 'reset2fa', userId: u.id, email: u.email })}
                        disabled={rowBusy}
                        title="Wipe this user's 2FA setting (use when they have lost their authenticator device AND recovery codes)."
                      >
                        {rowBusy && pending?.kind === 'reset2fa' ? '…' : ps.confirmResetTwofaBtn}
                      </button>
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => setPending({ kind: 'delete', userId: u.id, email: u.email })}
                        disabled={rowBusy || self}
                        title={self ? strings.titleSelf : strings.titleDelete}
                      >
                        {rowBusy && pending?.kind === 'delete' ? '…' : strings.delete}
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
            disabled={createBusy || atCap}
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
            disabled={createBusy || atCap}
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
            disabled={createBusy || atCap}
            style={{ width: '100%', marginBottom: 12 }}
          />
          <label className="small" htmlFor="newRole">{strings.fieldRole}</label>
          <select
            id="newRole"
            className="input"
            value={createRole}
            onChange={(e) => setCreateRole(e.target.value as AssignableRole)}
            disabled={createBusy || atCap}
            style={{ width: '100%', marginBottom: 6 }}
          >
            <option value="admin">{strings.roleAdminLabel}</option>
            <option value="operator">{strings.roleOperatorLabel}</option>
          </select>
          <p className="dim small" style={{ margin: '0 0 12px' }}>
            {createRole === 'admin' ? strings.roleAdminHint : strings.roleOperatorHint}
            {' '}
            <span className="dim">({strings.superadminCliOnly})</span>
          </p>
          {createErr && <p style={{ color: '#dc2626' }} className="small">{createErr}</p>}
          {createNote && <p style={{ color: '#16a34a' }} className="small">{createNote}</p>}
          <button className="btn" type="submit" disabled={createBusy || atCap}>
            {createBusy ? strings.creating : strings.create}
          </button>
        </form>
      </div>

      {pending && dialogProps && (
        <ConfirmDialog
          open={!!pending}
          title={dialogProps.title}
          body={dialogProps.body}
          confirmLabel={dialogProps.confirmLabel}
          cancelLabel={ps.confirmCancel}
          danger
          busy={rowBusyId === pending.userId}
          onConfirm={dispatchPending}
          onCancel={() => {
            if (rowBusyId !== pending.userId) setPending(null);
          }}
        />
      )}
    </>
  );
}
