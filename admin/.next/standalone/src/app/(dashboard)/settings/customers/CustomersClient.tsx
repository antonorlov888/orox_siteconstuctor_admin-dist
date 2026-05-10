'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

interface Row {
  id: string;
  customer_id: string;
  label: string | null;
  admin_vm_ip: string | null;
  host_vm_ips: string[];
  web_panel_url: string | null;
  vyos_router_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  has_web_panel_credentials: boolean;
  has_vyos_credentials: boolean;
}

interface CustomersClientStrings {
  addBtn: string;
  cancel: string;
  empty: string;
}

export default function CustomersClient({
  initial,
  strings,
}: {
  initial: Row[];
  strings?: CustomersClientStrings;
}) {
  const ts: CustomersClientStrings = strings ?? {
    addBtn: '+ Add customer',
    cancel: 'Cancel',
    empty: 'No customers yet — click + Add customer.',
  };
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(initial);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Add-form state.
  const [customerId, setCustomerId] = useState('');
  const [label, setLabel] = useState('');
  const [adminIp, setAdminIp] = useState('');
  const [hostIpsRaw, setHostIpsRaw] = useState('');
  const [webPanelUrl, setWebPanelUrl] = useState('');
  const [webPanelUser, setWebPanelUser] = useState('');
  const [webPanelPw, setWebPanelPw] = useState('');
  const [vyosUrl, setVyosUrl] = useState('');
  const [vyosUser, setVyosUser] = useState('');
  const [vyosPw, setVyosPw] = useState('');
  const [notes, setNotes] = useState('');

  function reset() {
    setCustomerId(''); setLabel(''); setAdminIp(''); setHostIpsRaw('');
    setWebPanelUrl(''); setWebPanelUser(''); setWebPanelPw('');
    setVyosUrl(''); setVyosUser(''); setVyosPw('');
    setNotes(''); setErr(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      const host_vm_ips = hostIpsRaw
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const body: Record<string, unknown> = {
        customer_id: customerId.trim(),
      };
      if (label.trim()) body.label = label.trim();
      if (adminIp.trim()) body.admin_vm_ip = adminIp.trim();
      if (host_vm_ips.length) body.host_vm_ips = host_vm_ips;
      if (webPanelUrl.trim()) body.web_panel_url = webPanelUrl.trim();
      if (webPanelUser.trim()) body.web_panel_user = webPanelUser.trim();
      if (webPanelPw) body.web_panel_password = webPanelPw;
      if (vyosUrl.trim()) body.vyos_router_url = vyosUrl.trim();
      if (vyosUser.trim()) body.vyos_user = vyosUser.trim();
      if (vyosPw) body.vyos_password = vyosPw;
      if (notes.trim()) body.notes = notes.trim();

      const res = await fetch('/api/settings/customers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      reset();
      setShowAdd(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, customer_id: string) {
    if (!window.confirm(`Delete customer "${customer_id}" — sure?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/settings/customers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? `HTTP ${res.status}`);
      }
      setRows((prev) => prev.filter((r) => r.id !== id));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="spacer" />
        <button
          type="button"
          className="btn"
          onClick={() => setShowAdd((v) => !v)}
          disabled={busy}
        >
          {showAdd ? ts.cancel : ts.addBtn}
        </button>
      </div>

      {showAdd && (
        <form onSubmit={submit} className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>New customer</h3>
          <label>
            <span>Customer ID *</span>
            <input
              className="input" required maxLength={64}
              value={customerId} onChange={(e) => setCustomerId(e.target.value)}
              placeholder="СФК-Ф2"
            />
          </label>
          <label>
            <span>Label</span>
            <input
              className="input" maxLength={120}
              value={label} onChange={(e) => setLabel(e.target.value)}
              placeholder="SFK Ф2 — Investor portal"
            />
          </label>
          <div className="row">
            <label style={{ flex: 1 }}>
              <span>Admin VM IP</span>
              <input
                className="input" value={adminIp}
                onChange={(e) => setAdminIp(e.target.value)}
                placeholder="203.0.113.4"
              />
            </label>
            <label style={{ flex: 2 }}>
              <span>Host VM IPs (space- or comma-separated)</span>
              <input
                className="input" value={hostIpsRaw}
                onChange={(e) => setHostIpsRaw(e.target.value)}
                placeholder="203.0.113.5 203.0.113.6"
              />
            </label>
          </div>

          <fieldset className="card" style={{ padding: 8, marginTop: 8 }}>
            <legend className="small dim">Hosting / web panel</legend>
            <label>
              <span>Panel URL</span>
              <input
                className="input" value={webPanelUrl}
                onChange={(e) => setWebPanelUrl(e.target.value)}
                placeholder="https://my.firstvds.example/cabinet"
              />
            </label>
            <div className="row">
              <label style={{ flex: 1 }}>
                <span>User</span>
                <input
                  className="input" value={webPanelUser}
                  onChange={(e) => setWebPanelUser(e.target.value)}
                />
              </label>
              <label style={{ flex: 1 }}>
                <span>Password</span>
                <input
                  className="input" type="password" value={webPanelPw}
                  onChange={(e) => setWebPanelPw(e.target.value)}
                  autoComplete="new-password"
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="card" style={{ padding: 8, marginTop: 8 }}>
            <legend className="small dim">VyOS / edge router</legend>
            <label>
              <span>Router URL</span>
              <input
                className="input" value={vyosUrl}
                onChange={(e) => setVyosUrl(e.target.value)}
                placeholder="https://vyos.local:8443/"
              />
            </label>
            <div className="row">
              <label style={{ flex: 1 }}>
                <span>User</span>
                <input
                  className="input" value={vyosUser}
                  onChange={(e) => setVyosUser(e.target.value)}
                />
              </label>
              <label style={{ flex: 1 }}>
                <span>Password</span>
                <input
                  className="input" type="password" value={vyosPw}
                  onChange={(e) => setVyosPw(e.target.value)}
                  autoComplete="new-password"
                />
              </label>
            </div>
          </fieldset>

          <label>
            <span>Notes</span>
            <textarea
              className="textarea" rows={3} maxLength={4000}
              value={notes} onChange={(e) => setNotes(e.target.value)}
            />
          </label>

          {err && <p className="error small">{err}</p>}
          <div className="row" style={{ marginTop: 8 }}>
            <span className="spacer" />
            <button type="submit" className="btn" disabled={busy}>
              {busy ? 'Saving…' : 'Create'}
            </button>
          </div>
        </form>
      )}

      {rows.length === 0 ? (
        <p className="dim">{ts.empty}</p>
      ) : (
        <table className="data" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Admin VM</th>
              <th>Host VMs</th>
              <th>Panel</th>
              <th>VyOS</th>
              <th>Updated</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.customer_id}</strong>
                  {r.label && <div className="small dim">{r.label}</div>}
                </td>
                <td className="small">{r.admin_vm_ip ?? <span className="dim">—</span>}</td>
                <td className="small">
                  {r.host_vm_ips.length === 0 ? <span className="dim">—</span> :
                    r.host_vm_ips.map((ip) => <div key={ip}>{ip}</div>)}
                </td>
                <td className="small">
                  {r.web_panel_url ? (
                    <a href={r.web_panel_url} target="_blank" rel="noreferrer">link</a>
                  ) : <span className="dim">—</span>}
                  {r.has_web_panel_credentials && <span title="creds stored"> 🔒</span>}
                </td>
                <td className="small">
                  {r.vyos_router_url ? (
                    <a href={r.vyos_router_url} target="_blank" rel="noreferrer">link</a>
                  ) : <span className="dim">—</span>}
                  {r.has_vyos_credentials && <span title="creds stored"> 🔒</span>}
                </td>
                <td className="small dim">{new Date(r.updated_at).toLocaleString()}</td>
                <td>
                  <button
                    type="button" className="btn small danger"
                    onClick={() => void remove(r.id, r.customer_id)}
                    disabled={busy}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
