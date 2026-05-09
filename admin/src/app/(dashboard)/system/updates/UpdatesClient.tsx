'use client';

import { useEffect, useRef, useState } from 'react';

interface Status {
  current_tag: string | null;
  latest_tag: string | null;
  update_available: boolean;
  poll_interval_seconds: number;
  fetch_error: string | null;
  /** v0.0.72 — surfaces the latest UpdateRun row when it's still running. */
  active_run?: ActiveRun | null;
}

interface ActiveRun {
  id: string;
  tag: string;
  source: 'webhook' | 'poll' | 'manual' | string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'rolled_back' | string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
}

interface AutoUpdateState {
  enabled: boolean;
  timer_states: { update: string; poll: string };
}

const PHASE_ORDER: Array<{ key: ActiveRun['status']; label: string }> = [
  { key: 'queued', label: 'Queued' },
  { key: 'running', label: 'Installing' },
  { key: 'succeeded', label: 'Done' },
];

function fmtElapsed(startedIso: string | null, finishedIso: string | null): string {
  if (!startedIso) return '';
  const start = new Date(startedIso).getTime();
  const end = finishedIso ? new Date(finishedIso).getTime() : Date.now();
  const s = Math.floor((end - start) / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

export default function UpdatesClient() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [autoUpdates, setAutoUpdates] = useState<AutoUpdateState | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoErr, setAutoErr] = useState<string | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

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

  async function refreshAutoUpdates() {
    try {
      const r = await fetch('/api/system/auto-updates', { cache: 'no-store' });
      if (!r.ok) {
        setAutoErr(`HTTP ${r.status}`);
        return;
      }
      const j = (await r.json()) as AutoUpdateState;
      setAutoUpdates(j);
      setAutoErr(null);
    } catch (e) {
      setAutoErr((e as Error).message);
    }
  }

  async function flipAutoUpdates(target: boolean) {
    setAutoBusy(true);
    setAutoErr(null);
    try {
      const r = await fetch('/api/system/auto-updates', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: target }),
      });
      const j = (await r.json()) as { ok?: boolean; warning?: string; error?: string; detail?: string };
      if (!r.ok) {
        setAutoErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
      } else if (j.warning) {
        setAutoErr(j.warning);
      }
      await refreshAutoUpdates();
    } finally {
      setAutoBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
    void refreshAutoUpdates();
    return () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
    };
  }, []);

  // v0.0.72 — auto-poll while a run is active.
  useEffect(() => {
    const isActive =
      status?.active_run &&
      (status.active_run.status === 'queued' || status.active_run.status === 'running');
    if (isActive && !pollTimer.current) {
      pollTimer.current = setInterval(() => void refresh(), 5000);
    } else if (!isActive && pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  }, [status]);

  async function runUpdate() {
    if (!confirm('Run the update job now?\n\nThe admin will pull the latest release, install it, and restart ff-admin. Your current session may end for ~10 seconds.')) return;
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
      // The poll loop above picks up the active run within 5s.
      setTimeout(() => void refresh(), 1500);
    } catch (e) {
      setMsg('Update triggered. Connection dropped — refresh in 10 seconds.');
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
  const ar = status.active_run;
  const arActive = ar && (ar.status === 'queued' || ar.status === 'running');

  return (
    <>
      {/* Active run banner */}
      {ar && (
        <div
          className="card"
          style={{
            marginTop: 16,
            maxWidth: 720,
            borderColor:
              ar.status === 'failed' || ar.status === 'rolled_back'
                ? 'var(--danger, #dc2626)'
                : ar.status === 'succeeded'
                ? 'var(--ok, #16a34a)'
                : 'var(--warn, #c80)',
          }}
        >
          <h3 style={{ marginTop: 0 }}>
            Update {ar.status === 'succeeded' ? 'completed' : ar.status === 'failed' || ar.status === 'rolled_back' ? 'failed' : 'in progress'}
            : <code>{ar.tag}</code>
          </h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
            {PHASE_ORDER.map((p) => {
              const reached = phaseReached(ar.status, p.key);
              const isCurrent = !reached && phaseReached(ar.status, p.key, true);
              const failed =
                p.key === 'running' && (ar.status === 'failed' || ar.status === 'rolled_back');
              return (
                <li key={p.key} style={{ display: 'flex', gap: 8, padding: '4px 0' }}>
                  <span
                    style={{
                      fontFamily: 'monospace',
                      fontSize: 18,
                      width: 24,
                      textAlign: 'center',
                      color: failed
                        ? 'var(--danger, #dc2626)'
                        : reached
                        ? 'var(--ok, #16a34a)'
                        : isCurrent
                        ? '#0a84ff'
                        : '#888',
                      animation: isCurrent ? 'pulse 1s ease-in-out infinite' : undefined,
                    }}
                  >
                    {failed ? '✗' : reached ? '✓' : isCurrent ? '●' : '○'}
                  </span>
                  <span style={{ color: !reached && !isCurrent ? '#888' : undefined }}>{p.label}</span>
                </li>
              );
            })}
          </ul>
          <p className="small dim" style={{ margin: 0 }}>
            source: <code>{ar.source}</code> · elapsed: <code>{fmtElapsed(ar.started_at, ar.finished_at)}</code>
          </p>
          {ar.error && (
            <p className="error small" style={{ marginTop: 8 }}>{ar.error}</p>
          )}
          <style>{`@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>
        </div>
      )}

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
              {autoUpdates?.enabled === false
                ? 'Auto-update is OFF. Click "Run update now" to install manually.'
                : `The auto-update timer will pull this within ${status.poll_interval_seconds}s. Or click below to trigger it now.`}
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
            disabled={busy || running || !status.update_available || !!arActive}
            title={
              arActive
                ? 'An update is already running.'
                : status.update_available
                ? 'Pull the latest release now and restart ff-admin.'
                : 'No update available; nothing to pull.'
            }
          >
            {running ? 'Triggering…' : 'Run update now'}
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

      {/* v0.0.72 — auto-update kill switch */}
      <div className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Auto-update</h3>
        {autoUpdates ? (
          <>
            <p className="small" style={{ marginTop: 0 }}>
              Status:{' '}
              <strong style={{ color: autoUpdates.enabled ? 'var(--ok, #16a34a)' : 'var(--danger, #dc2626)' }}>
                {autoUpdates.enabled ? 'ON' : 'OFF'}
              </strong>
              .{' '}
              {autoUpdates.enabled
                ? 'Both timers are firing. New releases install automatically.'
                : 'Both timers are stopped. The admin will not auto-update — only the manual button works.'}
            </p>
            <p className="dim small" style={{ marginTop: 6 }}>
              <code>ff-admin-update.timer</code>: <code>{autoUpdates.timer_states.update}</code>{' '}
              · <code>ff-admin-poll.timer</code>: <code>{autoUpdates.timer_states.poll}</code>
            </p>
            <div className="row" style={{ marginTop: 8, gap: 8 }}>
              {autoUpdates.enabled ? (
                <button
                  className="btn secondary"
                  onClick={() => flipAutoUpdates(false)}
                  disabled={autoBusy}
                  title="Stop both auto-update timers. Manual updates remain available."
                >
                  {autoBusy ? 'Stopping…' : 'Stop auto-update'}
                </button>
              ) : (
                <button
                  className="btn"
                  onClick={() => flipAutoUpdates(true)}
                  disabled={autoBusy}
                  title="Re-enable both auto-update timers."
                >
                  {autoBusy ? 'Starting…' : 'Resume auto-update'}
                </button>
              )}
            </div>
            {autoErr && <p className="error small" style={{ marginTop: 6 }}>{autoErr}</p>}
          </>
        ) : (
          <p className="dim small" style={{ margin: 0 }}>Loading…</p>
        )}
      </div>

      <div className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>What &quot;Run update now&quot; does</h3>
        <ol className="small dim" style={{ paddingLeft: 18, marginTop: 0 }}>
          <li>Queues a poll-and-run job via <code>ff-admin-poll.service</code> (returns instantly).</li>
          <li>The unit runs <code>update-poll-fallback</code> (enqueue) then <code>update-runner.sh</code> → <code>update-worker.js</code>.</li>
          <li>Worker checks out the new tag, runs prisma migrate deploy, npm ci + next build, restarts <code>ff-admin</code>, then rolls out the new commit to every host.</li>
          <li>Total wall-clock: ~2 minutes. Your session ends briefly during the restart; sign in again at the same URL.</li>
        </ol>
      </div>
    </>
  );
}

/** Has the run reached or passed `phase`? When `current` is true, treat this
 *  phase as the active one (returns true only if status === phase or maps to
 *  it). For 'running' we also map 'failed' / 'rolled_back' onto the same
 *  phase since failures happen during install. */
function phaseReached(
  runStatus: ActiveRun['status'],
  phase: ActiveRun['status'],
  current = false,
): boolean {
  const order = ['queued', 'running', 'succeeded'];
  const map: Record<string, string> = {
    queued: 'queued',
    running: 'running',
    failed: 'running',
    rolled_back: 'running',
    succeeded: 'succeeded',
  };
  const a = order.indexOf(map[runStatus] ?? 'queued');
  const b = order.indexOf(phase);
  if (current) return a === b;
  return a > b;
}
