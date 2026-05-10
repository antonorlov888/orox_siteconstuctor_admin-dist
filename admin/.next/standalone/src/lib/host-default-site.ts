/**
 * v0.0.9 — set (or clear) a host's "default site" — the slug that serves
 * at `http://<host-ip>/` (as opposed to `http://<host-ip>/<slug>/`).
 *
 * Mechanism: admin already has SSH + NOPASSWD sudo on every registered
 * host (same channel the provisioner uses for bootstrap). We write
 * `/etc/ff-host/default-site` and re-run the idempotent bootstrap which
 * regenerates `/etc/nginx/sites-enabled/00-ip-fallback.conf` to point the
 * root at the chosen slug. Everything finished steps log `skipped`.
 *
 * Rationale for not involving host-api: host-api runs as the unprivileged
 * `ff-host` user; writing `/etc/ff-host/default-site` + reloading nginx
 * requires sudo. Adding yet another sudo wrapper (like `ff-certbot`) would
 * duplicate the SSH surface admin already has. Fewer paths, fewer bugs.
 */

import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { execOnHost, connectToHost } from './ssh';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,49}$/;

export async function setHostDefaultSite(
  hostId: string,
  slug: string | null,
  /** v0.0.55: `if-missing` skips the write when the host already has a
   *  default-site pointer (idempotent, doesn't clobber an operator's
   *  manual choice). `force` always writes — used by the explicit
   *  "Make default" UI button. The default 'force' preserves
   *  pre-v0.0.55 callers' behaviour. */
  opts: { mode?: 'force' | 'if-missing' } = {}
): Promise<{ code: number; stderr: string; skipped?: boolean }> {
  if (slug !== null && !SLUG_RE.test(slug)) {
    throw new Error(`invalid slug: ${slug}`);
  }
  const mode = opts.mode ?? 'force';
  // Either write the pointer file with the slug, or delete it to fall back
  // to "no default site -> root returns 503".
  let writeCmd: string;
  if (slug === null) {
    writeCmd = `sudo -n rm -f /etc/ff-host/default-site`;
  } else if (mode === 'if-missing') {
    // Skip with status 0 + a marker line on stdout when the file already
    // has non-empty content, so the caller can detect the no-op.
    writeCmd =
      `if [ -s /etc/ff-host/default-site ]; then ` +
      `echo '[default-site] skipped: already set to '"$(sudo cat /etc/ff-host/default-site || true)"; ` +
      `exit 0; ` +
      `fi && ` +
      `printf '%s\\n' ${shellQuote(slug)} | sudo -n tee /etc/ff-host/default-site >/dev/null`;
  } else {
    writeCmd = `printf '%s\\n' ${shellQuote(slug)} | sudo -n tee /etc/ff-host/default-site >/dev/null`;
  }
  // v0.0.59: PUSH the latest bootstrap.sh from admin's local source tree
  // to the host BEFORE running it. Customer host VMs ship whatever
  // bootstrap.sh was current when they were first provisioned and never
  // auto-update — only admin does. Hosts on releases v0.0.18-v0.0.40
  // have a bootstrap.sh whose step_dirs runs `chown` after `chattr +a`
  // is set; that chown EPERMs and aborts before step_nginx_ip_fallback
  // ever runs, leaving /etc/ff-host/default-site empty regardless of
  // what we write here. v0.0.57 strip-restores chattr to work around it,
  // but the cleaner long-term fix is to also refresh the host's copy
  // of bootstrap.sh so that every future re-run is at admin's current
  // version. Best-effort: if the push fails (network blip, permissions),
  // fall through to the old in-place bootstrap.
  try {
    const sourceRoot = process.env.FF_INSTALL_DIR ?? '/opt/ff-admin';
    const localBootstrap = path.join(sourceRoot, 'vms', 'bootstrap.sh');
    const bootstrapBytes = await fsp.readFile(localBootstrap, 'utf8');
    const b64 = Buffer.from(bootstrapBytes, 'utf8').toString('base64');
    const conn = await connectToHost(hostId);
    try {
      // Write to a tmp file the SSH user owns, sudo-mv into place. Avoids
      // sudo-tee in case stdin gets prematurely closed by the sudo wrapper.
      await conn.ssh.execCommand(
        'umask 022 && cat > /tmp/ff-bootstrap.sh.b64 && base64 -d /tmp/ff-bootstrap.sh.b64 > /tmp/ff-bootstrap.sh && rm /tmp/ff-bootstrap.sh.b64',
        { stdin: b64 }
      );
      await conn.ssh.execCommand(
        'sudo -n install -m 0755 /tmp/ff-bootstrap.sh /opt/ff-host-src/vms/bootstrap.sh && rm /tmp/ff-bootstrap.sh'
      );
      // v0.0.67: also push the canonical ff-host-api.service unit.
      // Hosts bootstrapped pre-v0.0.41 run a unit whose ProtectSystem=strict
      // omits /var/sites from ReadWritePaths=. Domain-attach (which writes
      // /var/sites/<slug>.nginx.conf.tmp) then EROFS's. bootstrap.sh's
      // step_systemd would refresh the unit, but on those old hosts step_dirs
      // aborts first (the chattr/chown bug) so step_systemd never runs.
      // Pushing the unit straight from admin and reloading guarantees a
      // correct ReadWritePaths= regardless of which step bootstrap.sh
      // reaches. Best-effort — bootstrap.sh's own step_systemd is the
      // authoritative path.
      try {
        const localUnit = path.join(sourceRoot, 'vms', 'systemd', 'ff-host-api.service');
        const unitBytes = await fsp.readFile(localUnit, 'utf8');
        const unitB64 = Buffer.from(unitBytes, 'utf8').toString('base64');
        await conn.ssh.execCommand(
          'umask 022 && cat > /tmp/ff-host-api.service.b64 && base64 -d /tmp/ff-host-api.service.b64 > /tmp/ff-host-api.service && rm /tmp/ff-host-api.service.b64',
          { stdin: unitB64 }
        );
        await conn.ssh.execCommand(
          'if ! sudo -n cmp -s /tmp/ff-host-api.service /etc/systemd/system/ff-host-api.service 2>/dev/null; then ' +
            'sudo -n install -m 0644 /tmp/ff-host-api.service /etc/systemd/system/ff-host-api.service && ' +
            'sudo -n systemctl daemon-reload && ' +
            'sudo -n systemctl restart ff-host-api; ' +
          'fi; rm -f /tmp/ff-host-api.service'
        );
      } catch {
        // Best-effort: bootstrap.sh's step_systemd will catch up if this fails.
      }
    } finally {
      conn.ssh.dispose();
    }
  } catch {
    // Swallow — proceed with whatever bootstrap.sh is on the host.
    // The v0.0.57 chattr-strip wrap below still helps if the host has
    // an old-version bootstrap.sh.
  }

  // Regenerate the nginx ip-fallback vhost by re-running bootstrap. Every
  // finished step logs "skipped"; step_nginx_ip_fallback re-emits the
  // conf with the new default_slug and reloads nginx.
  //
  // v0.0.57: customer host VMs on releases v0.0.18-v0.0.40 ship a
  // bootstrap.sh whose step_dirs runs `chown ff-host /var/log/ff-host-
  // audit.jsonl` AFTER `chattr +a` is already applied. Under `set -e`
  // that chown fails with EPERM and aborts before step_nginx_ip_fallback
  // — the exact reason "Set as default" / autoheal silently no-op'd on
  // those installs. v0.0.41+ fixed it with `|| true`, but the host VM
  // doesn't auto-update — only the admin VM does — so customers still
  // hit it. We pre-strip and post-restore the +a flag from admin's
  // SSH session so the old bootstrap.sh's chown succeeds. Both ops are
  // best-effort so a host that doesn't have chattr (rare virtualised
  // FS) still proceeds.
  const bootstrapCmd =
    `sudo -n chattr -a /var/log/ff-host-audit.jsonl 2>/dev/null || true; ` +
    `sudo -n bash /opt/ff-host-src/vms/bootstrap.sh; rc=$?; ` +
    `sudo -n chattr +a /var/log/ff-host-audit.jsonl 2>/dev/null || true; ` +
    `exit $rc`;
  const result = await execOnHost(
    hostId,
    `${writeCmd} && ${bootstrapCmd} 2>&1 | tail -10`
  );
  const skipped = result.stdout.includes('[default-site] skipped');
  // result.code is `number | null` — null means the remote process was
  // killed without exiting (rare; treat as failure).
  return { code: result.code ?? -1, stderr: result.stderr, skipped };
}

function shellQuote(s: string): string {
  // Simple single-quote wrap with escape, safe for slug (validated above).
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * v0.0.67 — push admin's canonical ff-host-api.service unit to the host
 * and reload+restart only if the file changed.
 *
 * Why this exists: hosts bootstrapped pre-v0.0.41 run a unit whose
 * ProtectSystem=strict omits /var/sites from ReadWritePaths=. Any host-api
 * write under /var/sites (domain attach, slug rename) hits EROFS at
 * runtime. bootstrap.sh's step_systemd would refresh the unit, but on
 * those old hosts step_dirs aborts first (chattr/chown bug), so step_systemd
 * never runs. Calling this helper from any admin endpoint that's about to
 * trigger a host-api write to /var/sites guarantees a fresh unit.
 *
 * Best-effort: failures swallow so they don't block the operator action.
 * The unit comparison (`cmp -s`) keeps this idempotent — no daemon-reload
 * thrash on hosts that are already current.
 */
export async function ensureHostUnitFresh(hostId: string): Promise<void> {
  try {
    const sourceRoot = process.env.FF_INSTALL_DIR ?? '/opt/ff-admin';
    const localUnit = path.join(sourceRoot, 'vms', 'systemd', 'ff-host-api.service');
    const unitBytes = await fsp.readFile(localUnit, 'utf8');
    const unitB64 = Buffer.from(unitBytes, 'utf8').toString('base64');
    const conn = await connectToHost(hostId);
    try {
      await conn.ssh.execCommand(
        'umask 022 && cat > /tmp/ff-host-api.service.b64 && base64 -d /tmp/ff-host-api.service.b64 > /tmp/ff-host-api.service && rm /tmp/ff-host-api.service.b64',
        { stdin: unitB64 }
      );
      await conn.ssh.execCommand(
        'if ! sudo -n cmp -s /tmp/ff-host-api.service /etc/systemd/system/ff-host-api.service 2>/dev/null; then ' +
          'sudo -n install -m 0644 /tmp/ff-host-api.service /etc/systemd/system/ff-host-api.service && ' +
          'sudo -n systemctl daemon-reload && ' +
          'sudo -n systemctl restart ff-host-api; ' +
        'fi; rm -f /tmp/ff-host-api.service'
      );
    } finally {
      conn.ssh.dispose();
    }
  } catch {
    // Best-effort. The caller will surface any downstream EROFS error.
  }
}
