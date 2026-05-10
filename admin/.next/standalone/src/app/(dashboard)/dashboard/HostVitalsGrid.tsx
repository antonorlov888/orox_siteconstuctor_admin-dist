'use client';

import { useEffect, useState } from 'react';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

interface HostStats {
  ts: string;
  sites_disk?: { total: number; free: number; used: number; pct_used: number };
  ram?: { total: number; free: number; used: number; pct_used: number };
  loadavg?: [number, number, number];
  uptime_seconds?: number;
  cpus?: number;
}

interface HostRow {
  id: string;
  label: string;
  ip: string;
  stats: HostStats | null;
  err: string | null;
}

/**
 * v0.0.119 — per-active-host vitals grid. Fires GET /api/hosts/<id>/stats
 * for each host in parallel on mount, renders one card per host. We hit
 * the admin API (not the host-api directly), which proxies through the
 * SSH tunnel. Hosts that fail the call get an "unreachable" badge so an
 * outage isn't invisible.
 */
export default function HostVitalsGrid({
  hosts,
  strings,
}: {
  hosts: Array<{ id: string; label: string; ip: string }>;
  strings: Strings;
}) {
  const s = strings;
  const [rows, setRows] = useState<HostRow[]>(
    hosts.map((h) => ({ ...h, stats: null, err: null }))
  );

  useEffect(() => {
    let cancelled = false;
    async function fetchOne(h: { id: string }): Promise<{ stats: HostStats | null; err: string | null }> {
      try {
        const r = await fetch(`/api/hosts/${encodeURIComponent(h.id)}/stats`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!r.ok) return { stats: null, err: `HTTP ${r.status}` };
        const j = (await r.json()) as HostStats;
        return { stats: j, err: null };
      } catch (e) {
        return { stats: null, err: (e as Error).message || 'fetch_failed' };
      }
    }
    Promise.all(hosts.map((h) => fetchOne(h).then((r) => ({ id: h.id, ...r })))).then((results) => {
      if (cancelled) return;
      setRows((prev) => prev.map((r) => {
        const got = results.find((x) => x.id === r.id);
        if (!got) return r;
        return { ...r, stats: got.stats, err: got.err };
      }));
    });
    return () => { cancelled = true; };
  }, [hosts]);

  if (hosts.length === 0) return null;

  return (
    <div className="card">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h2 style={{ margin: 0 }}>{s.dashboardHostVitals}</h2>
        <span className="dim small" style={{ marginLeft: 8 }}>{s.dashboardHostVitalsHint}</span>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
        {rows.map((row) => (
          <VitalsCard key={row.id} row={row} strings={s} />
        ))}
      </div>
    </div>
  );
}

function VitalsCard({ row, strings: s }: { row: HostRow; strings: Strings }) {
  const stats = row.stats;
  const err = row.err;
  return (
    <div className="card" style={{ flex: '1 1 280px', minWidth: 260 }}>
      <div className="row" style={{ alignItems: 'baseline' }}>
        <strong>{row.label}</strong>
        <span className="dim small mono" style={{ marginLeft: 6 }}>{row.ip}</span>
        <span className="spacer" />
        {err && (
          <span className="error small">{s.dashboardVitalsUnreachable}</span>
        )}
      </div>
      {!stats && !err && <p className="dim small" style={{ marginTop: 8 }}>{s.dashboardVitalsLoading}</p>}
      {stats && (
        <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: '90px 1fr', gap: '4px 10px', fontSize: 13 }}>
          {stats.sites_disk && (
            <>
              <span className="dim">{s.dashboardVitalsDisk}</span>
              <span><Bar pct={stats.sites_disk.pct_used} /> {fmtGB(stats.sites_disk.used)} / {fmtGB(stats.sites_disk.total)} ({stats.sites_disk.pct_used.toFixed(0)}%)</span>
            </>
          )}
          {stats.ram && (
            <>
              <span className="dim">{s.dashboardVitalsRam}</span>
              <span><Bar pct={stats.ram.pct_used} /> {fmtGB(stats.ram.used)} / {fmtGB(stats.ram.total)} ({stats.ram.pct_used.toFixed(0)}%)</span>
            </>
          )}
          {stats.loadavg && (
            <>
              <span className="dim">{s.dashboardVitalsLoad}</span>
              <span className="mono">{stats.loadavg[0].toFixed(2)}{stats.cpus ? ` (${stats.cpus} ${s.dashboardVitalsCpus})` : ''}</span>
            </>
          )}
          {stats.uptime_seconds != null && (
            <>
              <span className="dim">{s.dashboardVitalsUptime}</span>
              <span className="mono">{fmtUptime(stats.uptime_seconds)}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function fmtGB(bytes: number): string {
  const gb = bytes / 1024 / 1024 / 1024;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 / 1024;
  return `${mb.toFixed(0)} MB`;
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function Bar({ pct }: { pct: number }) {
  const safe = Math.max(0, Math.min(100, pct));
  // Heat: <70 green, 70-89 amber, >=90 red.
  const color = safe >= 90 ? '#d33' : safe >= 70 ? '#dc7' : '#5a5';
  return (
    <span
      style={{
        display: 'inline-block',
        width: 60,
        height: 8,
        borderRadius: 4,
        background: 'var(--border)',
        verticalAlign: 'middle',
        marginRight: 6,
        position: 'relative',
        overflow: 'hidden',
      }}
      aria-hidden
    >
      <span
        style={{
          display: 'block',
          width: `${safe}%`,
          height: '100%',
          background: color,
        }}
      />
    </span>
  );
}
