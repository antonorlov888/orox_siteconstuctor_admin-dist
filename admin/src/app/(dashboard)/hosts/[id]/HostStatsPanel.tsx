'use client';

import { useEffect, useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

/**
 * v0.0.86 — disk / RAM / loadavg / uptime card on the per-host page.
 * Polls `/api/hosts/<id>/stats` once on mount. Operator clicks
 * "Refresh" to re-poll.
 */

interface Stats {
  ts: string;
  sites_disk: { total: number; free: number; used: number; pct_used: number };
  ram: { total: number; free: number; used: number; pct_used: number };
  loadavg: [number, number, number];
  uptime_seconds: number;
  cpus: number;
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

function fmtUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export default function HostStatsPanel({ hostId, strings }: { hostId: string; strings: Strings }) {
  const s = strings;
  const [stats, setStats] = useState<Stats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/hosts/${encodeURIComponent(hostId)}/stats`, { credentials: 'same-origin' });
      if (!r.ok) {
        const b = await r.json().catch(() => ({}));
        setErr(b.error || `${s.hostStatsFailedPrefix} (${r.status})`);
        return;
      }
      setStats(await r.json());
    } catch (e) {
      setErr(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void refresh(); }, [hostId]);

  return (
    <section className="card">
      <div className="row" style={{ alignItems: 'center', gap: 8 }}>
        <h2 style={{ margin: 0 }}>{s.hostStatsHeading}</h2>
        <span className="dim small">{stats ? new Date(stats.ts).toISOString().slice(0, 19) + 'Z' : '—'}</span>
        <span className="spacer" />
        <button type="button" className="btn small secondary" onClick={refresh} disabled={busy}>
          {busy ? s.hostStatsRefreshing : s.hostStatsRefresh}
        </button>
      </div>
      {err && <p className="error small" style={{ marginTop: 6 }}>{err}</p>}
      {stats && (
        <div className="row" style={{ alignItems: 'baseline', gap: 16, marginTop: 8, flexWrap: 'wrap' }}>
          <div>
            <div className="dim small">{s.hostStatsDiskLabel}</div>
            <div style={{ fontSize: '1.2em', fontWeight: 600 }}>
              {fmtBytes(stats.sites_disk.used)} / {fmtBytes(stats.sites_disk.total)}
            </div>
            <div className="small" style={{ color: stats.sites_disk.pct_used > 80 ? '#dc2626' : 'inherit' }}>
              {stats.sites_disk.pct_used.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="dim small">{s.hostStatsRamLabel}</div>
            <div style={{ fontSize: '1.2em', fontWeight: 600 }}>
              {fmtBytes(stats.ram.used)} / {fmtBytes(stats.ram.total)}
            </div>
            <div className="small" style={{ color: stats.ram.pct_used > 90 ? '#dc2626' : 'inherit' }}>
              {stats.ram.pct_used.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="dim small">{s.hostStatsLoadAvgLabel}</div>
            <div className="mono" style={{ fontSize: '1.1em' }}>
              {stats.loadavg.map((n) => n.toFixed(2)).join(' / ')}
            </div>
            <div className="dim small">{stats.cpus} {stats.cpus === 1 ? s.hostStatsCpuSuffix : s.hostStatsCpuSuffixPlural}</div>
          </div>
          <div>
            <div className="dim small">{s.hostStatsUptimeLabel}</div>
            <div style={{ fontSize: '1.2em', fontWeight: 600 }}>{fmtUptime(stats.uptime_seconds)}</div>
          </div>
        </div>
      )}
    </section>
  );
}
