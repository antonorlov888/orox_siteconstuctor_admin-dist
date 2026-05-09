#!/usr/bin/env node
/**
 * v0.0.33 — Customer-facing status page generator.
 *
 * SCOPE NOTE (vendor-vs-customer responsibility):
 *   WECO does NOT host the customer's status page. The vendor (NexaXT)
 *   has no production environment, no uptime SLA, and no public status
 *   page of its own to publish. THIS SCRIPT runs on the customer's
 *   admin VM, queries the customer's host fleet, and writes a static
 *   HTML to disk. The customer's pipeline serves it from THEIR own
 *   web infrastructure (S3 + CloudFront, nginx static, GitHub Pages,
 *   Statuspage.io upload, etc).
 *
 *   The bank's TPRM checklist asking "URL to your status page"
 *   refers to the customer's deployment, not the vendor's. See
 *   docs/SHARED_RESPONSIBILITY.md.
 *
 * Cron usage (customer-side, on the admin VM):
 *   *\/5 * * * * cd /opt/ff-admin/admin && /usr/bin/npm run status:render \
 *                   -- --out /var/www/status/index.html
 *
 * Output: a single-page HTML showing each registered host's last
 * known healthz state, last successful deploy, and uptime over the
 * trailing 30 days (computed from AuditEvent rows: update.succeeded
 * minus update.failed).
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { prisma } from '../src/lib/db';
import { getTunnel, closeAll } from '../src/lib/tunnel';
import { decrypt } from '../src/lib/crypto';

interface HostStatus {
  id: string;
  label: string;
  ip: string;
  reachable: boolean;
  rendererVersion: string | null;
  schemaVersions: number[];
  lastDeploy: Date | null;
  failures30d: number;
  successes30d: number;
  errorMessage?: string;
}

async function checkHost(host: {
  id: string;
  label: string;
  ip: string;
  ssh_port: number;
  encrypted_credentials: string;
  key_version: number;
  encrypted_api_token: string | null;
  renderer_version: string | null;
  supported_schema_versions: number[];
}): Promise<HostStatus> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [successes30d, failures30d, lastDeploy] = await Promise.all([
    prisma.auditEvent.count({
      where: {
        action: 'site.deploy',
        target_id: host.id,
        created_at: { gte: since },
      },
    }),
    prisma.auditEvent.count({
      where: {
        action: 'update.failed',
        target_id: host.id,
        created_at: { gte: since },
      },
    }),
    prisma.auditEvent.findFirst({
      where: { action: 'site.deploy', target_id: host.id },
      orderBy: { created_at: 'desc' },
      select: { created_at: true },
    }),
  ]);

  const status: HostStatus = {
    id: host.id,
    label: host.label,
    ip: host.ip,
    reachable: false,
    rendererVersion: host.renderer_version,
    schemaVersions: host.supported_schema_versions ?? [],
    lastDeploy: lastDeploy?.created_at ?? null,
    failures30d,
    successes30d,
  };

  if (!host.encrypted_api_token) {
    status.errorMessage = 'no api token (bootstrap incomplete)';
    return status;
  }

  try {
    // Open SSH tunnel; hit /capabilities to confirm the host is up.
    const tun = await getTunnel(host.id);
    const token = decrypt(host.encrypted_api_token, host.id, host.key_version);
    const res = await fetch(`http://127.0.0.1:${tun.port}/capabilities`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    status.reachable = res.ok;
    if (!res.ok) status.errorMessage = `capabilities returned ${res.status}`;
  } catch (err) {
    status.errorMessage = (err as Error).message.slice(0, 200);
  }
  return status;
}

function uptimePct(s: HostStatus): string {
  const total = s.successes30d + s.failures30d;
  if (total === 0) return '—';
  return ((s.successes30d / total) * 100).toFixed(2) + '%';
}

function renderHtml(rows: HostStatus[]): string {
  const generated = new Date().toISOString();
  const totalReachable = rows.filter((r) => r.reachable).length;
  const overall = rows.length === 0 ? 'unknown' : totalReachable === rows.length ? 'OK' : 'degraded';
  const overallColor = overall === 'OK' ? '#16a34a' : overall === 'degraded' ? '#d97706' : '#64748b';

  const tbody = rows
    .map((r) => {
      const dot = r.reachable ? '#16a34a' : '#dc2626';
      const last = r.lastDeploy ? r.lastDeploy.toISOString().replace('T', ' ').slice(0, 16) : '—';
      const err = r.errorMessage ? `<small style="color:#dc2626">${escape(r.errorMessage)}</small>` : '';
      return `
        <tr>
          <td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${dot};margin-right:8px"></span>${escape(r.label)}</td>
          <td><code>${escape(r.ip)}</code></td>
          <td>${r.reachable ? 'reachable' : 'unreachable'} ${err}</td>
          <td>${escape(r.rendererVersion ?? '—')}</td>
          <td>${last}</td>
          <td>${uptimePct(r)}</td>
          <td>${r.successes30d}/${r.failures30d}</td>
        </tr>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Status — WECO fleet</title>
<style>
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
  body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f172a;line-height:1.6;background:#f8fafc;padding:32px 24px}
  .wrap{max-width:960px;margin:0 auto}
  h1{font-size:1.6rem;margin-bottom:6px}
  .meta{color:#64748b;font-size:.875rem;margin-bottom:24px}
  .overall{display:inline-block;padding:6px 14px;border-radius:999px;color:#fff;font-weight:600;background:${overallColor};margin-bottom:24px}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden}
  th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:.9rem}
  th{background:#f1f5f9;font-weight:600}
  tr:last-child td{border-bottom:0}
  footer{margin-top:24px;color:#64748b;font-size:.8rem}
  footer a{color:#1e3a8a}
</style>
</head>
<body><div class="wrap">
  <h1>Fleet status</h1>
  <p class="meta">Generated: ${generated}. Refresh schedule: every 5 minutes (cron-driven).</p>
  <span class="overall">Overall: ${overall}</span>
  <table>
    <thead><tr><th>Host</th><th>IP</th><th>State</th><th>Renderer</th><th>Last deploy</th><th>Uptime 30d</th><th>OK/Fail</th></tr></thead>
    <tbody>
${tbody}
    </tbody>
  </table>
  <footer>
    Generated by <code>render-status-page.ts</code> on the customer's admin VM.
    WECO is self-hosted software; this status page reflects the customer's
    deployment, not the vendor (NexaXT). See <code>docs/SHARED_RESPONSIBILITY.md</code>.
  </footer>
</div></body></html>
`;
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c),
  );
}

async function main(): Promise<void> {
  let outPath = '/var/www/status/index.html';
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--out') outPath = process.argv[++i];
  }

  const hosts = await prisma.hostVM.findMany({
    select: {
      id: true,
      label: true,
      ip: true,
      ssh_port: true,
      encrypted_credentials: true,
      key_version: true,
      encrypted_api_token: true,
      renderer_version: true,
      supported_schema_versions: true,
    },
    orderBy: { label: 'asc' },
  });

  const results: HostStatus[] = [];
  for (const h of hosts) {
    try {
      results.push(await checkHost(h));
    } catch (err) {
      results.push({
        id: h.id,
        label: h.label,
        ip: h.ip,
        reachable: false,
        rendererVersion: h.renderer_version,
        schemaVersions: h.supported_schema_versions ?? [],
        lastDeploy: null,
        failures30d: 0,
        successes30d: 0,
        errorMessage: (err as Error).message.slice(0, 200),
      });
    }
  }

  const html = renderHtml(results);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, html, 'utf8');
  process.stdout.write(`render-status-page: wrote ${outPath} (${results.length} hosts)\n`);
  closeAll();
}

main()
  .catch((err) => {
    process.stderr.write(`render-status-page: fatal: ${(err as Error).message}\n`);
    process.exit(1);
  })
  .finally(() => {
    // Make sure tunnels close so the process exits cleanly under cron.
    closeAll();
  });
