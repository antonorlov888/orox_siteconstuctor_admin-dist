'use client';

import { useEffect, useState } from 'react';

interface Status {
  current_tag: string | null;
  latest_tag: string | null;
  update_available: boolean;
  poll_interval_seconds: number;
  fetch_error: string | null;
}

export default function UpdatesClient() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function refresh() {
    setErr(null);
    setBusy(true);
    try {
      const r = await fetch('/api/system/update', { cache: 'no-store' });
      const j = (await r.json()) as Status & { error?: string };
      if (!r.ok) {
        setErr(j.error ?? `HTTP ${r.status}`);
        return;
      }
      setStatus(j);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function runUpdate() {
    if (!confirm('Run the update job now?\n\nThe admin will pull the latest release, install it, and restart ff-admin. Your current page will lose its session for ~10 seconds — log in again at the same URL.')) return;
    setErr(null);
    setMsg(null);
    setRunning(true);
    try {
      const r = await fetch('/api/system/update', { method: 'POST' });
      const j = (await r.json()) as { ok?: boolean; new_tag?: string | null; message?: string; detail?: string; error?: string };
      if (!r.ok || !j.ok) {
        setErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setMsg(j.message ?? 'Update triggered.');
      // Try to refresh status — likely fails because ff-admin restarted.
      // The user reload after restart re-fetches.
      setTimeout(() => void refresh(), 3000);
    } catch (e) {
      // Likely a fetch abort because ff-admin restarted mid-request.
      setMsg(
        'Update triggered. Connection dropped — that almost certainly means ff-admin is restarting. Refresh this page in 10 seconds.',
      );
    } finally {
      setRunning(false);
    }
  }

  if (!status) {
    return (
      <div className="card" style={{ marginTop: 16 }}>
        <p>Loading…</p>
      </div>
    );
  }

  const isCurrent =
    status.current_tag && status.latest_tag && status.current_tag === status.latest_tag;

  return (
    <>
      <div className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h2 style={{ marginTop: 0 }}>Versions</h2>
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px' }}>
          <dt>Installed</dt>
          <dd className="mono">
            {status.current_tag ?? <span className="dim">unknown (release-tag file missing)</span>}
          </dd>
          <dt>Latest published</dt>
          <dd className="mono">
            {status.latest_tag ?? (
              <span className="dim">
                couldn&apos;t reach GitHub
                {status.fetch_error ? ` (${status.fetch_error})` : ''}
              </span>
            )}
          </dd>
          <dt>Auto-poll cadence</dt>
          <dd className="mono small">every {status.poll_interval_seconds}s (ff-admin-update.timer)</dd>
        </dl>

        {status.update_available ? (
          <div className="card" style={{ marginTop: 12, borderColor: 'var(--warn, #c80)', padding: 12 }}>
            <p style={{ margin: 0, color: 'var(--warn, #c80)' }}>
              <strong>Update available</strong> — {status.current_tag} → {status.latest_tag}.
            </p>
            <p className="dim small" style={{ marginTop: 6 }}>
              The auto-update timer will pull this within {status.poll_interval_seconds}s. Or click below to trigger it now.
            </p>
          </div>
        ) : isCurrent ? (
          <p style={{ marginTop: 12, color: 'var(--ok, #070)' }}>
            ✓ Up to date.
          </p>
        ) : null}

        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          <button className="btn secondary" onClick={refresh} disabled={busy || running}>
            {busy ? 'Checking…' : 'Check for updates'}
          </button>
          <button
            className="btn"
            onClick={runUpdate}
            disabled={busy || running || !status.update_available}
            title={
              status.update_available
                ? 'Pull the latest release now and restart ff-admin.'
                : 'No update available; nothing to pull.'
            }
          >
            {running ? 'Running…' : 'Run update now'}
          </button>
        </div>

        {err && (
          <div className="card" style={{ marginTop: 12, borderColor: 'var(--danger, #d33)', padding: 12 }}>
            <p className="error small" style={{ margin: 0 }}>{err}</p>
          </div>
        )}
        {msg && (
          <div className="card" style={{ marginTop: 12, borderColor: 'var(--ok, #070)', padding: 12 }}>
            <p style={{ color: 'var(--ok, #070)', margin: 0 }}>{msg}</p>
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>What "Run update now" does</h3>
        <ol className="small dim" style={{ paddingLeft: 18, marginTop: 0 }}>
          <li>Triggers the existing <code>ff-admin-update.service</code> systemd unit (the same one the timer fires).</li>
          <li>That runs <code>update-runner.sh</code> → <code>update-worker.js</code> (release rollout).</li>
          <li>Then runs <code>auto-heal-defaults.js</code> (host default-site backfill — fixes the &quot;site at /&lt;slug&gt;/ but not at /&quot; case automatically).</li>
          <li>Restarts <code>ff-admin</code> with the new code.</li>
          <li>Your session ends; sign in again at the same URL.</li>
        </ol>
      </div>
    </>
  );
}
