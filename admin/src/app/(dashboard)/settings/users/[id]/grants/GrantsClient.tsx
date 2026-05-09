'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

interface Host {
  id: string;
  label: string;
  ip: string;
}
interface HostGrant {
  host_id: string;
  granted_at: string;
}
interface SiteGrant {
  host_id: string;
  slug: string;
  granted_at: string;
}

interface Props {
  userId: string;
  userEmail: string;
  userRole: string;
  /** v0.0.67 — only meaningful for `admin` role; ignored for others. */
  aclMode?: string;
  hosts: Host[];
  hostGrants: HostGrant[];
  siteGrants: SiteGrant[];
}

export default function GrantsClient({
  userId,
  userEmail,
  userRole,
  aclMode,
  hosts,
  hostGrants,
  siteGrants,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function flipAclMode(target: 'strict' | 'legacy_full') {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/users/${userId}/acl-mode`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ acl_mode: target }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setErr(j.error ?? `HTTP ${r.status}`);
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  const [newSiteSlug, setNewSiteSlug] = useState<Record<string, string>>({});

  const grantedHostIds = new Set(hostGrants.map((g) => g.host_id));
  const sitesByHost = new Map<string, SiteGrant[]>();
  for (const g of siteGrants) {
    const list = sitesByHost.get(g.host_id) ?? [];
    list.push(g);
    sitesByHost.set(g.host_id, list);
  }

  async function call(method: 'POST' | 'DELETE', body: Record<string, unknown>) {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/admin/grants', {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setErr(j.error ?? `HTTP ${r.status}`);
        return false;
      }
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {userRole === 'admin' && (
        <div className="card" style={{ background: 'rgba(217,119,6,0.06)', borderColor: 'rgba(217,119,6,0.3)', marginBottom: 16 }}>
          <p className="small" style={{ margin: 0 }}>
            <strong>ACL mode:</strong> <code>{aclMode ?? 'legacy_full'}</code>.{' '}
            {aclMode === 'strict' ? (
              <>Grants below ARE enforced for {userEmail} (admin in strict mode is gated like operator).</>
            ) : (
              <>Grants below are <strong>NOT</strong> enforced — admin in legacy_full has full access. Flip to <code>strict</code> to enforce.</>
            )}
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              className="btn secondary"
              type="button"
              disabled={busy || aclMode === 'strict'}
              onClick={() => flipAclMode('strict')}
            >
              Switch to strict
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={busy || aclMode === 'legacy_full'}
              onClick={() => flipAclMode('legacy_full')}
            >
              Switch to legacy_full
            </button>
          </div>
        </div>
      )}
      {userRole === 'superadmin' && (
        <div className="card" style={{ background: 'rgba(217,119,6,0.06)', borderColor: 'rgba(217,119,6,0.3)', marginBottom: 16 }}>
          <p className="small" style={{ margin: 0 }}>
            <strong>Note:</strong> {userEmail} is <code>superadmin</code> — always has full access regardless of grants.
          </p>
        </div>
      )}

      {err && (
        <div className="card" style={{ background: 'rgba(220,38,38,0.06)', borderColor: 'rgba(220,38,38,0.3)', marginBottom: 16 }}>
          <p className="small" style={{ margin: 0, color: '#dc2626' }}>{err}</p>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {hosts.length === 0 && <p className="dim small">No hosts registered yet.</p>}
        {hosts.map((h) => {
          const granted = grantedHostIds.has(h.id);
          const sites = sitesByHost.get(h.id) ?? [];
          return (
            <div key={h.id} className="card" style={{ padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <strong>{h.label}</strong>{' '}
                  <span className="dim small">({h.ip})</span>
                </div>
                {granted ? (
                  <button
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => call('DELETE', { user_id: userId, host_id: h.id })}
                  >
                    Revoke host-wide grant
                  </button>
                ) : (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => call('POST', { user_id: userId, host_id: h.id })}
                  >
                    Grant full host access
                  </button>
                )}
              </div>

              {granted ? (
                <p className="dim small" style={{ margin: 0 }}>
                  ● Operator can edit any site on this host (host-wide grant). Per-site grants ignored
                  while this is active.
                </p>
              ) : (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {sites.length === 0 && <span className="dim small">No per-site grants.</span>}
                    {sites.map((s) => (
                      <span
                        key={s.slug}
                        style={{
                          background: 'var(--light)',
                          padding: '4px 10px',
                          borderRadius: 999,
                          fontSize: '0.8125rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <code style={{ background: 'transparent', padding: 0 }}>{s.slug}</code>
                        <button
                          onClick={() => call('DELETE', { user_id: userId, host_id: h.id, slug: s.slug })}
                          style={{
                            background: 'transparent',
                            border: 0,
                            cursor: 'pointer',
                            color: '#dc2626',
                            fontSize: '0.875rem',
                            padding: 0,
                          }}
                          aria-label={`Revoke ${s.slug}`}
                          disabled={busy}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input"
                      type="text"
                      placeholder="site-slug-to-grant"
                      pattern="^[a-z0-9]+(-[a-z0-9]+)*$"
                      value={newSiteSlug[h.id] ?? ''}
                      onChange={(e) =>
                        setNewSiteSlug((prev) => ({ ...prev, [h.id]: e.target.value }))
                      }
                      style={{ flex: 1, fontSize: '0.875rem' }}
                    />
                    <button
                      className="btn btn-outline"
                      disabled={busy || !(newSiteSlug[h.id] ?? '').trim()}
                      onClick={async () => {
                        const slug = (newSiteSlug[h.id] ?? '').trim();
                        if (!slug) return;
                        const ok = await call('POST', { user_id: userId, host_id: h.id, slug });
                        if (ok) setNewSiteSlug((prev) => ({ ...prev, [h.id]: '' }));
                      }}
                    >
                      Grant site
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
