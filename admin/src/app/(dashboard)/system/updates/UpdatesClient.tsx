'use client';

import { useEffect, useRef, useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

interface Status {
  current_tag: string | null;
  latest_tag: string | null;
  update_available: boolean;
  poll_interval_seconds: number;
  fetch_error: string | null;
  /** v0.0.72 — surfaces the latest UpdateRun row when it's still running. */
  active_run?: ActiveRun | null;
  /** v0.0.125 — auto-update watchdog flags. Shown as warning banners. */
  watchdog_flags?: WatchdogFlag[];
}

interface WatchdogFlag {
  name: string;
  detail: string;
  mtime: string;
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

function buildPhaseOrder(s: Strings): Array<{ key: ActiveRun['status']; label: string }> {
  return [
    { key: 'queued', label: s.systemUpdatesPhaseQueued },
    { key: 'running', label: s.systemUpdatesPhaseInstalling },
    { key: 'succeeded', label: s.systemUpdatesPhaseDone },
  ];
}

function fmtElapsed(startedIso: string | null, finishedIso: string | null, t: Strings): string {
  if (!startedIso) return '';
  const start = new Date(startedIso).getTime();
  const end = finishedIso ? new Date(finishedIso).getTime() : Date.now();
  const total = Math.max(0, Math.floor((end - start) / 1000));
  const sub = (tpl: string, n: number): string => tpl.replace('{n}', String(n));
  if (total < 60) return sub(t.hostStatsUptimeSecTpl, total);
  const m = Math.floor(total / 60);
  return `${sub(t.hostStatsUptimeMinTpl, m)} ${sub(t.hostStatsUptimeSecTpl, total % 60)}`;
}

export default function UpdatesClient({ strings }: { strings: Strings }) {
  const s = strings;
  const PHASE_ORDER = buildPhaseOrder(s);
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
    if (!confirm(s.systemUpdatesConfirmRunNow)) return;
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
      setMsg(j.message ?? s.systemUpdatesUpdateTriggered);
      // The poll loop above picks up the active run within 5s.
      setTimeout(() => void refresh(), 1500);
    } catch (e) {
      setMsg(s.systemUpdatesConnectionDropped);
    } finally {
      setRunning(false);
    }
  }

  if (!status) {
    return (
      <div className="card" style={{ marginTop: 16 }}>
        <p>{s.systemUpdatesLoading}</p>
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
            {s.systemUpdatesActiveRunHeadingPrefix}{' '}
            {ar.status === 'succeeded'
              ? s.systemUpdatesUpdateCompleted
              : ar.status === 'failed' || ar.status === 'rolled_back'
              ? s.systemUpdatesUpdateFailed
              : s.systemUpdatesUpdateInProgress}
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
            {s.systemUpdatesSourceLabel}: <code>{translateSource(ar.source, s)}</code> · {s.systemUpdatesElapsedLabel}:{' '}
            <code>{fmtElapsed(ar.started_at, ar.finished_at, s)}</code>
          </p>
          {ar.error && (
            <p className="error small" style={{ marginTop: 8 }}>{ar.error}</p>
          )}
          <style>{`@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }`}</style>
        </div>
      )}

      {status.watchdog_flags && status.watchdog_flags.length > 0 && (
        <div
          className="card"
          style={{
            marginTop: 16,
            maxWidth: 720,
            borderColor: 'var(--warn, #c80)',
          }}
        >
          <h2 style={{ marginTop: 0 }}>{s.systemUpdatesWatchdogHeading}</h2>
          <p className="dim small" style={{ marginTop: 0 }}>
            {s.systemUpdatesWatchdogIntro}
          </p>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {status.watchdog_flags.map((f) => (
              <li key={f.name} style={{ marginBottom: 6 }}>
                <strong className="mono">{f.name}</strong>
                <span className="dim small" style={{ marginLeft: 6 }}>
                  ({new Date(f.mtime).toLocaleString()})
                </span>
                <div className="mono small" style={{ marginTop: 2 }}>
                  {f.detail}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h2 style={{ marginTop: 0 }}>{s.systemUpdatesVersionsHeading}</h2>
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px' }}>
          <dt>{s.systemUpdatesInstalled}</dt>
          <dd className="mono">
            {status.current_tag ?? <span className="dim">{s.systemUpdatesUnknownReleaseTagMissing}</span>}
          </dd>
          <dt>{s.systemUpdatesLatestPublished}</dt>
          <dd className="mono">
            {status.latest_tag ?? (
              <span className="dim">
                {s.systemUpdatesCouldNotReachGithub}
                {status.fetch_error ? ` (${status.fetch_error})` : ''}
              </span>
            )}
          </dd>
          <dt>{s.systemUpdatesAutoPollCadence}</dt>
          <dd className="mono small">
            {s.systemUpdatesAutoPollCadenceValue.replace(
              '{seconds}',
              String(status.poll_interval_seconds),
            )}
          </dd>
        </dl>

        {status.update_available ? (
          <div className="card" style={{ marginTop: 12, borderColor: 'var(--warn, #c80)', padding: 12 }}>
            <p style={{ margin: 0, color: 'var(--warn, #c80)' }}>
              <strong>{s.systemUpdatesUpdateAvailable}</strong> — {status.current_tag} → {status.latest_tag}.
            </p>
            <p className="dim small" style={{ marginTop: 6 }}>
              {autoUpdates?.enabled === false
                ? s.systemUpdatesAutoUpdateOffHint
                : s.systemUpdatesAutoUpdateOnHint.replace(
                    '{seconds}',
                    String(status.poll_interval_seconds),
                  )}
            </p>
          </div>
        ) : isCurrent ? (
          <p style={{ marginTop: 12, color: 'var(--ok, #070)' }}>
            {s.systemUpdatesUpToDate}
          </p>
        ) : null}

        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          <button className="btn secondary" onClick={refresh} disabled={busy || running}>
            {busy ? s.systemUpdatesChecking : s.systemUpdatesCheckForUpdates}
          </button>
          <button
            className="btn"
            onClick={runUpdate}
            disabled={busy || running || !status.update_available || !!arActive}
            title={
              arActive
                ? s.systemUpdatesTooltipAlreadyRunning
                : status.update_available
                ? s.systemUpdatesTooltipPullNow
                : s.systemUpdatesTooltipNoUpdate
            }
          >
            {running ? s.systemUpdatesTriggering : s.systemUpdatesRunUpdateNow}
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
        <h3 style={{ marginTop: 0 }}>{s.systemUpdatesAutoUpdateHeading}</h3>
        {autoUpdates ? (
          <>
            <p className="small" style={{ marginTop: 0 }}>
              {s.systemUpdatesAutoStatusLabel}:{' '}
              <strong style={{ color: autoUpdates.enabled ? 'var(--ok, #16a34a)' : 'var(--danger, #dc2626)' }}>
                {autoUpdates.enabled ? s.systemUpdatesAutoStatusOn : s.systemUpdatesAutoStatusOff}
              </strong>
              .{' '}
              {autoUpdates.enabled
                ? s.systemUpdatesAutoOnDescription
                : s.systemUpdatesAutoOffDescription}
            </p>
            <p className="dim small" style={{ marginTop: 6 }}>
              <code>ff-admin-update.timer</code>: <code>{translateTimerState(autoUpdates.timer_states.update, s)}</code>{' '}
              · <code>ff-admin-poll.timer</code>: <code>{translateTimerState(autoUpdates.timer_states.poll, s)}</code>
            </p>
            <div className="row" style={{ marginTop: 8, gap: 8 }}>
              {autoUpdates.enabled ? (
                <button
                  className="btn secondary"
                  onClick={() => flipAutoUpdates(false)}
                  disabled={autoBusy}
                  title={s.systemUpdatesTooltipStop}
                >
                  {autoBusy ? s.systemUpdatesStopping : s.systemUpdatesStopAutoUpdate}
                </button>
              ) : (
                <button
                  className="btn"
                  onClick={() => flipAutoUpdates(true)}
                  disabled={autoBusy}
                  title={s.systemUpdatesTooltipResume}
                >
                  {autoBusy ? s.systemUpdatesStarting : s.systemUpdatesResumeAutoUpdate}
                </button>
              )}
            </div>
            {autoErr && <p className="error small" style={{ marginTop: 6 }}>{autoErr}</p>}
          </>
        ) : (
          <p className="dim small" style={{ margin: 0 }}>{s.systemUpdatesLoading}</p>
        )}
      </div>

      <div className="card" style={{ marginTop: 16, maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>{s.systemUpdatesWhatRunDoesHeading}</h3>
        <ol className="small dim" style={{ paddingLeft: 18, marginTop: 0 }}>
          <li>{s.systemUpdatesWhatBullet1}</li>
          <li>{s.systemUpdatesWhatBullet2}</li>
          <li>{s.systemUpdatesWhatBullet3}</li>
          <li>{s.systemUpdatesWhatBullet4}</li>
        </ol>
      </div>
    </>
  );
}

/**
 * v0.0.130 — translate the small set of well-known systemd timer states
 * surfaced by /api/system/auto-updates. Anything we don't recognise (e.g. a
 * raw "static" or "transient") falls through to the original string.
 */
function translateTimerState(raw: string, t: Strings): string {
  if (raw === 'enabled') return t.systemUpdatesAutoTimerStatusEnabled;
  if (raw === 'disabled' || raw === 'masked') return t.systemUpdatesAutoTimerStatusDisabled;
  return raw;
}

/**
 * v0.0.130 — translate the active-run source value. Recognised values are
 * 'webhook', 'poll', 'manual'; anything else passes through.
 */
function translateSource(raw: string, t: Strings): string {
  if (raw === 'poll') return t.systemUpdatesSourcePoll;
  if (raw === 'webhook') return t.systemUpdatesSourceWebhook;
  if (raw === 'manual') return t.systemUpdatesSourceManual;
  return raw;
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
