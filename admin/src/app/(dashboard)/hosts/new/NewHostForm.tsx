'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * v0.0.70 — phase-based progress UI for "Add host".
 *
 * Old UI dumped the raw bootstrap stream into a `<pre>`, which gives the
 * operator no idea where they are in a 25-step pipeline. The new UI parses
 * the stream for two line shapes:
 *
 *   `[admin] <text>`                              — admin-side step
 *   `[<ts>] <step>: <status> <detail>`            — bootstrap.sh step
 *
 * Steps are bucketed into 5 phases. Each phase shows a status icon, name,
 * substep count, elapsed time, and the latest substep's detail. Raw log
 * stays available behind a toggle for power users.
 */

type StepStatus = 'pending' | 'running' | 'ok' | 'skipped' | 'error';

interface SubStep {
  name: string;
  status: StepStatus;
  detail: string;
  ts: number;
}

interface Phase {
  id: string;
  label: string;
  /** Step names that belong to this phase (order = expected execution). */
  members: string[];
}

// Canonical phase + step ordering. Names match what bootstrap.sh emits and
// what provisioner.ts streams via `[admin] X` markers. Adding a new step
// upstream means appending it here too — otherwise it falls through to the
// "extra" bucket and is rendered without grouping.
function buildPhases(s: Strings): Phase[] {
  return [
    {
      id: 'connect',
      label: s.hostsNewPhaseConnect,
      members: ['admin.connected', 'admin.probe', 'admin.uploading', 'admin.upload-complete'],
    },
    {
      id: 'system',
      label: s.hostsNewPhaseSystem,
      members: ['bootstrap_start', 'apt_install', 'nodejs', 'timesyncd', 'user', 'dirs', 'bearer', 'env'],
    },
    {
      id: 'build',
      label: s.hostsNewPhaseBuild,
      members: ['repo', 'git_init_if_tarball', 'build', 'pdfjs'],
    },
    {
      id: 'tls',
      label: s.hostsNewPhaseTls,
      members: [
        'certbot_wrapper',
        'sudoers',
        'host_tls',
        'nginx_conf',
        'nginx_security_headers',
        'nginx_security_txt',
        'nginx_ip_fallback',
        'nginx_reload',
      ],
    },
    {
      id: 'service',
      label: s.hostsNewPhaseService,
      members: ['systemd_unit', 'service', 'fail2ban', 'ufw', 'heartbeat', 'bootstrap_done'],
    },
    {
      id: 'verify',
      label: s.hostsNewPhaseVerify,
      members: ['admin.expected-commit', 'admin.smoketest', 'admin.host_id'],
    },
  ];
}

const ICON: Record<StepStatus, string> = {
  pending: '○',
  running: '●',
  ok: '✓',
  skipped: '–',
  error: '✗',
};

const COLOR: Record<StepStatus, string> = {
  pending: '#888',
  running: '#0a84ff',
  ok: '#16a34a',
  skipped: '#888',
  error: '#dc2626',
};

function phaseStatus(steps: SubStep[]): StepStatus {
  if (steps.length === 0) return 'pending';
  if (steps.some((s) => s.status === 'error')) return 'error';
  if (steps.some((s) => s.status === 'running')) return 'running';
  if (steps.every((s) => s.status === 'ok' || s.status === 'skipped')) return 'ok';
  return 'running';
}

function parseLine(line: string): SubStep | null {
  // Bootstrap line: `[2026-05-07T15:42:11Z] build: error host-api npm run build failed`
  const bs = /^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\]\s+([a-z_]+):\s+(\w+)\s*(.*)$/.exec(line);
  if (bs) {
    const [, , name, status, detail] = bs;
    let s: StepStatus;
    switch (status) {
      case 'ok': s = 'ok'; break;
      case 'skipped': s = 'skipped'; break;
      case 'error': s = 'error'; break;
      case 'warn': s = 'ok'; break; // treat warn as success for phase rollup
      default: s = 'running';
    }
    return { name, status: s, detail: detail.trim(), ts: Date.now() };
  }
  // Admin line: `[admin] connected` / `[admin] uploading source from X to ...`
  // We map a few common substrings to canonical step names so the UI rolls
  // them into the Connect / Verify phases.
  const am = /^\[admin\]\s+(.+)$/.exec(line);
  if (am) {
    const text = am[1].trim();
    let name = 'admin.misc';
    let status: StepStatus = 'ok';
    if (/^connected\b/i.test(text)) name = 'admin.connected';
    else if (/^running\s+host\s+probe/i.test(text)) name = 'admin.probe';
    else if (/^uploading\s+source/i.test(text)) { name = 'admin.uploading'; status = 'running'; }
    else if (/^upload\s+complete/i.test(text)) name = 'admin.upload-complete';
    else if (/^smoke[- ]?test/i.test(text)) name = 'admin.smoketest';
    else if (/^host_id=/i.test(text)) name = 'admin.host_id';
    else if (/^expected[-_ ]?commit/i.test(text)) name = 'admin.expected-commit';
    else if (/^ERROR:/i.test(text)) { name = 'admin.error'; status = 'error'; }
    return { name, status, detail: text, ts: Date.now() };
  }
  return null;
}

function fmtElapsed(ms: number): string {
  if (ms < 1000) return '0s';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

export default function NewHostForm({ strings }: { strings: Strings }) {
  const s = strings;
  const PHASES = useMemo(() => buildPhases(s), [s]);
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [ip, setIp] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('root');
  const [authType, setAuthType] = useState<'key' | 'password'>('key');
  const [privateKey, setPrivateKey] = useState('');
  const [sshPassword, setSshPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [log, setLog] = useState<string>('');
  const [showRawLog, setShowRawLog] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hostId, setHostId] = useState<string | null>(null);
  const [steps, setSteps] = useState<SubStep[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number>(Date.now());
  const stepIndex = useRef<Map<string, SubStep>>(new Map());

  // Tick the elapsed timer while busy.
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [busy]);

  // Bucket steps into phases (memoised so each tick of the timer doesn't
  // re-bucket the whole list).
  const phaseSubsteps = useMemo(() => {
    const m = new Map<string, SubStep[]>();
    for (const p of PHASES) m.set(p.id, []);
    for (const st of steps) {
      const phase = PHASES.find((p) => p.members.includes(st.name));
      if (phase) m.get(phase.id)!.push(st);
    }
    return m;
  }, [steps, PHASES]);

  function ingestLines(text: string) {
    const lines = text.split('\n');
    let changed = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const parsed = parseLine(line);
      if (!parsed) continue;
      // De-dupe by name: keep only the latest event per step (e.g. running
      // → ok). bootstrap.sh emits one line per step transition, so this
      // collapses cleanly.
      stepIndex.current.set(parsed.name, parsed);
      changed = true;
    }
    if (changed) {
      setSteps([...stepIndex.current.values()]);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    setLog('');
    setSteps([]);
    setHostId(null);
    setStartedAt(Date.now());
    setNow(Date.now());
    stepIndex.current.clear();
    try {
      const res = await fetch('/api/hosts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          authType === 'key'
            ? {
                label,
                ip,
                ssh_port: Number(sshPort),
                ssh_user: sshUser,
                auth_type: 'key',
                private_key: privateKey,
              }
            : {
                label,
                ip,
                ssh_port: Number(sshPort),
                ssh_user: sshUser,
                auth_type: 'password',
                ssh_password: sshPassword,
              },
        ),
      });
      if (!res.body) {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error ?? 'request failed');
        setHostId(json.host_id);
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buffered = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = dec.decode(value, { stream: true });
        buffered += chunk;
        setLog((prev) => prev + chunk);
        ingestLines(chunk);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const match = /\[admin\] host_id=([0-9a-f-]+)/.exec(buffered);
      if (match) setHostId(match[1]);
      const errorLine = /\[admin\] ERROR: ([^\n]+)/.exec(buffered);
      if (errorLine) throw new Error(errorLine[1]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const elapsed = startedAt != null ? now - startedAt : 0;
  const allDone = !busy && hostId != null && err == null;

  return (
    <>
      <h1>{s.hostsNewHeading}</h1>
      <p className="dim small">{s.hostsNewDescription}</p>

      {!busy && !startedAt && (
        <form onSubmit={submit} className="card">
          <label>
            <span>{s.hostsNewFieldLabel}</span>
            <input className="input" required value={label} onChange={(e) => setLabel(e.target.value)} placeholder={s.hostsNewLabelPlaceholder} />
          </label>
          <div className="row">
            <label style={{ flex: 2 }}>
              <span>{s.hostsNewFieldIp}</span>
              <input className="input" required value={ip} onChange={(e) => setIp(e.target.value)} placeholder={s.hostsNewIpPlaceholder} />
            </label>
            <label style={{ width: 140 }}>
              <span>{s.hostsNewFieldSshPort}</span>
              <input className="input" type="number" required value={sshPort} onChange={(e) => setSshPort(e.target.value)} />
            </label>
            <label style={{ flex: 1 }}>
              <span>{s.hostsNewFieldSshUser}</span>
              <input className="input" required value={sshUser} onChange={(e) => setSshUser(e.target.value)} />
            </label>
          </div>
          <fieldset className="card" style={{ marginBottom: 8, padding: 8 }}>
            <legend className="small dim" style={{ padding: '0 6px' }}>{s.hostsNewSshAuthMethod}</legend>
            <div className="row" style={{ gap: 16 }}>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="radio"
                  name="auth_type"
                  value="key"
                  checked={authType === 'key'}
                  onChange={() => setAuthType('key')}
                  disabled={busy}
                />
                <span>{s.hostsNewAuthKey}</span>
              </label>
              <label className="row" style={{ gap: 6 }}>
                <input
                  type="radio"
                  name="auth_type"
                  value="password"
                  checked={authType === 'password'}
                  onChange={() => setAuthType('password')}
                  disabled={busy}
                />
                <span>{s.hostsNewAuthPassword}</span>
              </label>
            </div>
            <p className="dim small" style={{ marginTop: 4 }}>{s.hostsNewAuthHelp}</p>
          </fieldset>
          {authType === 'key' && (
            <label>
              <span>{s.hostsNewKeyLabel}</span>
              <input
                type="file"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const text = await f.text();
                  setPrivateKey(text.replace(/\r\n/g, '\n').trim() + '\n');
                }}
                style={{ marginBottom: 8 }}
              />
              <textarea
                className="textarea"
                required={authType === 'key'}
                rows={10}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder={s.hostsNewKeyPlaceholder}
              />
              <p className="dim small" style={{ marginTop: 4 }}>{s.hostsNewKeyHelp}</p>
            </label>
          )}
          {authType === 'password' && (
            <label>
              <span>{s.hostsNewPasswordLabel}</span>
              <div className="row" style={{ gap: 8 }}>
                <input
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  required={authType === 'password'}
                  value={sshPassword}
                  onChange={(e) => setSshPassword(e.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn small secondary"
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={busy}
                >
                  {showPassword ? s.hostsNewPasswordHide : s.hostsNewPasswordShow}
                </button>
              </div>
              <p className="dim small" style={{ marginTop: 4 }}>{s.hostsNewPasswordHelp}</p>
            </label>
          )}
          {ip && sshUser && (
            <div
              className="card"
              style={{
                background: 'var(--bg-alt, #111)',
                padding: 8,
                fontFamily: 'monospace',
                fontSize: 12,
              }}
            >
              <p className="dim small" style={{ margin: 0 }}>
                {s.hostsNewSshPreviewIntro}
              </p>
              <code style={{ display: 'block', marginTop: 4, wordBreak: 'break-all' }}>
                {authType === 'key'
                  ? `ssh -p ${sshPort || 22} -i <your-key-file> ${sshUser}@${ip}`
                  : `ssh -p ${sshPort || 22} ${sshUser}@${ip}   ${s.hostsNewSshPreviewSuffix}`}
              </code>
            </div>
          )}
          <div className="row">
            <button className="btn" type="submit" disabled={busy}>
              {s.hostsNewSubmit}
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={busy}
              onClick={() => router.push('/hosts')}
            >
              {s.hostsNewCancel}
            </button>
          </div>
          {err && <p className="error small">{err}</p>}
        </form>
      )}

      {(startedAt || busy || allDone) && (
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>
              {allDone ? s.hostsNewBootstrapComplete : err ? s.hostsNewBootstrapFailed : s.hostsNewBootstrapInProgress}
            </h3>
            <span className="dim small">{s.hostsNewElapsedLabel} {fmtElapsed(elapsed)}</span>
          </div>

          {/* Phase checklist */}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {PHASES.map((phase) => {
              const subs = phaseSubsteps.get(phase.id) ?? [];
              const status = phaseStatus(subs);
              const lastDetail = subs.length > 0 ? subs[subs.length - 1].detail : '';
              const errSub = subs.find((s) => s.status === 'error');
              return (
                <li
                  key={phase.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                    padding: '8px 0',
                    borderBottom: '1px solid #2a2a2a',
                  }}
                >
                  <span
                    style={{
                      color: COLOR[status],
                      fontFamily: 'monospace',
                      fontSize: 18,
                      width: 24,
                      textAlign: 'center',
                      animation: status === 'running' ? 'pulse 1s ease-in-out infinite' : undefined,
                    }}
                  >
                    {ICON[status]}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: status === 'pending' ? '#888' : undefined }}>
                      {phase.label}
                      {subs.length > 0 && (
                        <span className="dim small" style={{ marginLeft: 8 }}>
                          ({subs.filter((s) => s.status === 'ok' || s.status === 'skipped').length}/{phase.members.length})
                        </span>
                      )}
                    </div>
                    {(errSub || lastDetail) && (
                      <div className="small" style={{ color: errSub ? COLOR.error : '#aaa', marginTop: 2 }}>
                        {errSub ? `${errSub.name}: ${errSub.detail}` : lastDetail}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {hostId && (
            <p style={{ marginTop: 12 }}>
              {s.hostsNewHostCreated}{' '}
              <a href={`/hosts/${hostId}`}>{hostId}</a>
            </p>
          )}
          {err && <p className="error small" style={{ marginTop: 8 }}>{err}</p>}

          <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn secondary"
              onClick={() => setShowRawLog((v) => !v)}
            >
              {showRawLog ? s.hostsNewHideDetails : s.hostsNewShowDetails}
            </button>
            {!busy && (
              <button
                type="button"
                className="btn secondary"
                onClick={() => router.push('/hosts')}
              >
                {s.hostsNewBackToHosts}
              </button>
            )}
            {!busy && err && (
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  setStartedAt(null);
                  setSteps([]);
                  setLog('');
                  setHostId(null);
                  setErr(null);
                  stepIndex.current.clear();
                }}
              >
                {s.hostsNewTryAgain}
              </button>
            )}
          </div>

          {showRawLog && (
            <pre
              style={{
                marginTop: 12,
                background: '#000',
                padding: 8,
                fontSize: 11,
                maxHeight: 400,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
              }}
            >
              {log || '…'}
            </pre>
          )}

          <style>{`
            @keyframes pulse {
              0%, 100% { opacity: 1; }
              50% { opacity: 0.4; }
            }
          `}</style>
        </div>
      )}
    </>
  );
}
