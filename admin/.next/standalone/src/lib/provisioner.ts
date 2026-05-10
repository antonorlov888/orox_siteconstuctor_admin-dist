import bcrypt from 'bcryptjs';
import { NodeSSH } from 'node-ssh';
import { prisma } from './db';
import {
  encryptJson,
  encrypt,
  randomHex,
  type HostCredentials,
} from './crypto';
import { audit } from './audit';
import { hostClient } from './host-client';
import { readRemoteFile } from './ssh';
import { buildHostVerifier } from './host-key';
import { requireCapacity, getLicenseStatus } from './license';

/**
 * Host provisioning orchestrator.
 *
 *   1. Admin caller supplies SSH creds + metadata.
 *   2. We encrypt creds at rest (AES-GCM, AAD = host.id).
 *   3. We generate a 32-byte hex bearer locally, store bcrypt(bearer) and
 *      AES-GCM(bearer) in the row.
 *   4. SSH in, git clone, and run bootstrap.sh with API_TOKEN=<bearer>.
 *   5. scp-read /var/log/ff-bootstrap.json and parse per-step status.
 *   6. Flip bootstrap_state to {ok | failed_at_step_X}. Status -> active on ok.
 *   7. Smoke-test by calling host-api /capabilities over the SSH tunnel.
 *
 * Bootstrap is expected to be idempotent (W1's responsibility), so "Resume"
 * just re-runs bootstrap.sh.
 */

/**
 * v0.0.74 — auth method is now a discriminated union. Provide either a PEM
 * private key (the default) or a password. Passwords are stored AES-GCM
 * encrypted under the same envelope as keys (AAD = host.id).
 */
export type CreateHostInput = {
  label: string;
  ip: string;
  sshPort: number;
  sshUser: string;
  actorUserId?: string | null;
  ip_for_audit?: string | null;
} & (
  | { authType: 'key'; privateKey: string /* PEM */; password?: never }
  | { authType: 'password'; password: string; privateKey?: never }
);

export interface BootstrapStepLog {
  step: string;
  status: 'ok' | 'failed' | 'skipped';
  details?: string;
}
export interface BootstrapLog {
  started_at?: string;
  finished_at?: string;
  steps: BootstrapStepLog[];
  error?: string;
}

/**
 * Create a host row + run bootstrap.
 *
 * onProgress streams log lines back to the caller (e.g. SSE endpoint).
 */
export async function createHost(
  input: CreateHostInput,
  onProgress?: (line: string) => void
): Promise<{ hostId: string }> {
  let creds: HostCredentials;
  if (input.authType === 'key') {
    // Normalize the key: strip CRLF (Windows paste), trim, ensure trailing \n.
    // ssh2 is picky about these — "Unsupported key format" errors are commonly
    // just CRLF artifacts or missing trailing newline.
    const normalizedKey = input.privateKey.replace(/\r\n/g, '\n').trim() + '\n';

    if (
      !normalizedKey.includes('-----BEGIN') ||
      !normalizedKey.includes('-----END')
    ) {
      throw new Error(
        'SSH key does not look like PEM: missing BEGIN/END markers. Paste the ' +
          'full key including header and footer lines, or use the file upload.'
      );
    }
    if (normalizedKey.includes('-----BEGIN ENCRYPTED')) {
      throw new Error(
        'Passphrase-protected SSH keys are not supported in Phase 1. Use an ' +
          'unencrypted key (e.g. ssh-keygen -p -f <key> to strip the passphrase).'
      );
    }

    creds = { ssh_user: input.sshUser, auth_type: 'key', key: normalizedKey };
  } else {
    // v0.0.74 — password auth path. Special characters are fine here because
    // the password never enters a shell; it goes directly to ssh2's connect()
    // option. The shell-interpolation gate (shellSafe below) only applies to
    // hostname/user/UUID values that are concatenated into bootstrap commands.
    if (!input.password || input.password.length === 0) {
      throw new Error('SSH password is required when authType=password.');
    }
    if (input.password.length > 4096) {
      throw new Error('SSH password is unreasonably long (>4096 chars).');
    }
    creds = { ssh_user: input.sshUser, auth_type: 'password', password: input.password };
  }

  // License gate: refuse to add another host if the current active count is at
  // or above the license cap. `active` + `pending` + `update_failed` all count
  // — a half-bootstrapped host still consumes the entitlement slot until the
  // operator deletes it.
  const existingHostCount = await prisma.hostVM.count();
  await requireCapacity('max_hosts', existingHostCount);

  // Generate bearer up front, stash encrypted + bcrypt.
  // M-4: bcrypt cost bumped 10 -> 12. The bearer is high-entropy (32 hex =
  // 128 bits) so cost 10 is already overkill cryptographically, but the
  // DB-stored bcrypt hash is what an exfiltrator attacks — cost 12 makes
  // offline attacks ~4x harder with a one-time ~300ms cost at provision.
  const bearer = randomHex(32);
  const tokenHash = await bcrypt.hash(bearer, 12);

  // Create the row first so we have host.id to use as AAD. A duplicate IP
  // raises Prisma P2002 which we translate into a helpful message.
  let row;
  try {
    row = await prisma.hostVM.create({
      data: {
        label: input.label,
        ip: input.ip,
        ssh_port: input.sshPort,
        // temp placeholder; we overwrite with a real value using host.id as AAD
        encrypted_credentials: 'pending',
        status: 'pending',
        bootstrap_state: 'pending',
      },
    });
  } catch (err: unknown) {
    // Prisma known-error code for unique-constraint violations.
    const msg = (err as { code?: string }).code === 'P2002'
      ? `A host with IP ${input.ip} already exists. Open its page and click "Resume bootstrap", or delete it first.`
      : (err as Error).message;
    throw new Error(msg);
  }

  await prisma.hostVM.update({
    where: { id: row.id },
    data: {
      encrypted_credentials: encryptJson(creds, row.id, 1),
      encrypted_api_token: encrypt(bearer, row.id, 1),
      api_token_hash: tokenHash,
    },
  });

  await audit({
    actorUserId: input.actorUserId,
    ip: input.ip_for_audit,
    action: 'host.add',
    targetType: 'host',
    targetId: row.id,
    meta: { label: input.label, ip: input.ip },
  });

  // Kick off bootstrap in-process. For a production deployment this would be
  // a background job; Phase 1 runs it inline and the API response streams.
  try {
    await runBootstrap(row.id, input, bearer, onProgress);
    return { hostId: row.id };
  } catch (err) {
    // v0.0.105 — derive a more useful bootstrap_state from the error message
    // so the dashboard surfaces "where" the failure happened, not just "step unknown".
    const msg = (err as Error).message || String(err);
    let phase = 'failed_at_step_unknown';
    if (msg.startsWith('ssh_auth_failed')) phase = 'failed_at_ssh_auth';
    else if (msg.startsWith('ssh_connect_refused')) phase = 'failed_at_ssh_connect';
    else if (msg.startsWith('ssh_connect_timeout')) phase = 'failed_at_ssh_connect';
    else if (msg.startsWith('ssh_dns_failed')) phase = 'failed_at_ssh_connect';
    else if (msg.startsWith('ssh_host_unreachable')) phase = 'failed_at_ssh_connect';
    else if (msg.startsWith('ssh_hostkey_mismatch')) phase = 'failed_at_hostkey';
    else if (msg.startsWith('ssh_connect_failed')) phase = 'failed_at_ssh_connect';
    else if (/passwordless sudo/i.test(msg)) phase = 'failed_at_sudo_check';
    else if (/SSH session cannot run commands/i.test(msg)) phase = 'failed_at_ssh_probe';
    await prisma.hostVM.update({
      where: { id: row.id },
      data: {
        status: 'error',
        bootstrap_state: phase,
        bootstrap_log_json: { error: msg, steps: [] },
      },
    });
    throw err;
  }
}

/**
 * Re-run bootstrap on an existing host row (button on host detail page).
 * Loads the existing bearer from encrypted storage.
 */
export async function resumeBootstrap(
  hostId: string,
  onProgress?: (line: string) => void,
  actorUserId?: string | null
): Promise<void> {
  const host = await prisma.hostVM.findUnique({ where: { id: hostId } });
  if (!host) throw new Error('host not found');
  if (!host.encrypted_api_token) {
    throw new Error(
      'host has no stored bearer; delete and re-add to regenerate'
    );
  }
  const { decryptJson, decrypt } = await import('./crypto');
  const creds = decryptJson<HostCredentials>(
    host.encrypted_credentials,
    host.id,
    host.key_version
  );
  const bearer = decrypt(host.encrypted_api_token, host.id, host.key_version);
  await audit({
    actorUserId,
    action: 'host.resume_bootstrap',
    targetType: 'host',
    targetId: hostId,
  });
  await runBootstrap(
    hostId,
    {
      label: host.label,
      ip: host.ip,
      sshPort: host.ssh_port,
      sshUser: creds.ssh_user,
      ...(creds.auth_type === 'key'
        ? { authType: 'key' as const, privateKey: creds.key }
        : { authType: 'password' as const, password: creds.password }),
    },
    bearer,
    onProgress
  );
}

type RunBootstrapInput = {
  ip: string;
  sshPort: number;
  sshUser: string;
  label: string;
} & (
  | { authType: 'key'; privateKey: string; password?: never }
  | { authType: 'password'; password: string; privateKey?: never }
);

async function runBootstrap(
  hostId: string,
  input: RunBootstrapInput,
  bearer: string,
  onProgress?: (line: string) => void
): Promise<void> {
  await prisma.hostVM.update({
    where: { id: hostId },
    data: { bootstrap_state: 'running', status: 'provisioning' },
  });

  // Monorepo: admin + host share one git repo. Rather than the host clone
  // from GitHub (requires a PAT baked into the URL and leaves a token on the
  // host disk during the run), admin uploads the source tree directly via
  // SSH. The admin VM already has the monorepo at FF_INSTALL_DIR — that's
  // how admin itself got installed — so we just scp the same bytes over.
  const sourceRoot = process.env.FF_INSTALL_DIR ?? '/opt/ff-admin';

  // F-02: validate every value that will be interpolated into shell commands
  // constructed below. The current flow uses scp-based upload (a8f65c9), so
  // there is no user-controlled *URL* interpolation left — but `input.ip` and
  // `input.sshUser` still end up in shell text (hostId, filenames, cleanup
  // commands) and are therefore restricted to a safe charset.
  shellSafe(input.sshUser);
  shellSafe(input.ip);
  shellSafe(hostId);

  const ssh = new NodeSSH();
  // F-01: host-key verification — TOFU-capture on first provisioning connect,
  // strict compare on resume.
  const gate = await buildHostVerifier(hostId);
  try {
    try {
      await ssh.connect({
        host: input.ip,
        port: input.sshPort,
        username: input.sshUser,
        ...(input.authType === 'key'
          ? { privateKey: input.privateKey }
          // tryKeyboard helps when the server only advertises keyboard-interactive
          // for password auth (common on hardened sshd configs).
          : { password: input.password, tryKeyboard: true }),
        readyTimeout: 20_000,
        ...(input.authType === 'key' ? { tryKeyboard: false } : {}),
        hostVerifier: gate.verifier,
      });
    } catch (connErr) {
      // v0.0.105 — map known connect errors to clear, actionable messages
      // with stable error-code prefixes (greppable by support / dashboard).
      // Without this, node-ssh bubbles up its raw message ("All configured
      // authentication methods failed", "connect ECONNREFUSED", etc.) and
      // operators see no hint which knob to turn.
      const raw = (connErr as Error).message || String(connErr);
      const code = (connErr as { code?: string }).code;
      let mapped: string;
      if (/All configured authentication methods failed/i.test(raw)) {
        const knob = input.authType === 'key'
          ? 'private key'
          : 'password';
        mapped =
          `ssh_auth_failed: ${input.sshUser}@${input.ip}:${input.sshPort} rejected the supplied ${knob}. ` +
          `Check (a) the SSH user exists on the host, (b) the ${knob} is correct, ` +
          `(c) the user's key is in ~/.ssh/authorized_keys (or password auth is enabled). ` +
          `For Pool-B test VMs the user is "adminff" with the 805 key.`;
      } else if (code === 'ECONNREFUSED' || /ECONNREFUSED/i.test(raw)) {
        mapped =
          `ssh_connect_refused: nothing listening on ${input.ip}:${input.sshPort}. ` +
          `Check (a) the IP is correct, (b) sshd is running, (c) port ${input.sshPort} matches the host's sshd config.`;
      } else if (code === 'ETIMEDOUT' || /ETIMEDOUT|Timed? *out/i.test(raw)) {
        mapped =
          `ssh_connect_timeout: ${input.ip}:${input.sshPort} unreachable within 20s. ` +
          `Check firewall / security group / Cloudflare blocking inbound SSH.`;
      } else if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || /getaddrinfo|ENOTFOUND/i.test(raw)) {
        mapped = `ssh_dns_failed: cannot resolve ${input.ip}. Use a numeric IPv4 if DNS is flaky.`;
      } else if (code === 'EHOSTUNREACH' || /EHOSTUNREACH/i.test(raw)) {
        mapped = `ssh_host_unreachable: no route to ${input.ip}. Check VPC / VPN / routing.`;
      } else if (/host[- ]?key|hostkey|verification failed|fingerprint mismatch/i.test(raw)) {
        mapped =
          `ssh_hostkey_mismatch: the host's SSH fingerprint does not match what was captured on the previous bootstrap. ` +
          `If this is a legitimate VM rebuild, delete the host from /hosts and re-add. Otherwise treat as a possible MITM.`;
      } else {
        mapped = `ssh_connect_failed: ${raw.slice(0, 200)}`;
      }
      throw new Error(mapped);
    }
    await gate.persist();
    onProgress?.('[admin] connected\n');

    // Pre-flight: confirm the SSH session can actually run commands. Some
    // cloud-init setups (notably Yandex Cloud when user-data supplies only an
    // ssh-key and no users: section) put the key in /root/.ssh/authorized_keys
    // with `command="echo ...; exit 142"` as a trap, so exec always exits 142
    // with our requested command *discarded*. Detect that early and return a
    // clear, actionable error instead of silently failing later.
    const probe = await ssh.execCommand('echo ff-probe-ok');
    const probeOk =
      probe.code === 0 && probe.stdout.trim() === 'ff-probe-ok';
    if (!probeOk) {
      const hint = probe.stdout.includes('login as the user')
        ? ' — SSH key is trapped behind a ForceCommand (cloud-init default for root). ' +
          'Recreate the VM with a cloud-init user-data block that creates a real user ' +
          '(users: [{name: <user>, sudo: "ALL=(ALL) NOPASSWD:ALL", ssh_authorized_keys: [...]}]) ' +
          'and connect as that user instead of root.'
        : '';
      throw new Error(
        `SSH session cannot run commands on ${input.sshUser}@${input.ip}: ` +
          `exit=${probe.code} stdout=${JSON.stringify(probe.stdout.slice(0, 200))} ` +
          `stderr=${JSON.stringify(probe.stderr.slice(0, 200))}${hint}`
      );
    }

    // Check whether the SSH user already has passwordless sudo. We need sudo
    // for mkdir /opt, bootstrap.sh, and chown steps; if missing, fail fast
    // rather than grind through half the steps before breaking.
    const sudoProbe = await ssh.execCommand('sudo -n true 2>&1');
    if (sudoProbe.code !== 0) {
      throw new Error(
        `SSH user ${input.sshUser} does not have passwordless sudo on ${input.ip}: ` +
          `${(sudoProbe.stdout || sudoProbe.stderr).slice(0, 200)}. ` +
          `Bootstrap requires NOPASSWD sudo (see admin VM's adminffkz setup for the cloud-init recipe).`
      );
    }

    // Ensure /opt/ff-host-src exists and is writable by the SSH user. On
    // resume the directory has files from the previous provision — wipe its
    // contents (not the dir itself) so tar can't collide with read-only or
    // foreign-owned files. bootstrap.sh will re-chown as needed afterward.
    const mk = await ssh.execCommand(
      'sudo mkdir -p /opt/ff-host-src && sudo find /opt/ff-host-src -mindepth 1 -delete 2>/dev/null; sudo chown "$USER":"$USER" /opt/ff-host-src'
    );
    if (mk.code !== 0) {
      throw new Error(
        `failed to prepare /opt/ff-host-src: ${(mk.stderr || mk.stdout).slice(0, 200)}`
      );
    }
    onProgress?.(`[admin] uploading source from ${sourceRoot} to /opt/ff-host-src ...\n`);

    // Two-step upload: tar locally → scp file → remote extract. Safer than
    // piping tar's stdout through ssh stdin (which hit pipe/backpressure
    // issues in practice). node-ssh's putDirectory had a validate-filter bug
    // that tried to ship 600MB of node_modules.
    const { spawn } = await import('node:child_process');
    const { mkdtemp, rm } = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const scratch = await mkdtemp(path.join(os.tmpdir(), 'ff-prov-'));
    const localTar = path.join(scratch, 'src.tar');
    const remoteTar = `/tmp/ff-src.${hostId}.${Date.now()}.tar`;
    try {
      const tarArgs = [
        '-C', sourceRoot,
        '--exclude=./admin/node_modules',
        '--exclude=./vms/host-api/node_modules',
        '--exclude=./vms/renderer/node_modules',
        '--exclude=./admin/.next',
        '--exclude=./.git',
        '--exclude=./admin/dist',
        '--exclude=./vms/host-api/dist',
        '--exclude=./vms/renderer/dist',
        '--exclude=./admin/.env',
        '--exclude=./admin/tsconfig.tsbuildinfo',
        // v0.0.27 — re-audit critical #10. The previous list missed several
        // sensitive trees that could leak from the admin VM to a freshly-
        // provisioned host. Operators may have accumulated SSH keys, dev
        // .env, scratch backups, or compiled scripts/dist with embedded
        // secrets in those paths. Hosts only need the canonical source.
        '--exclude=./admin/.env.example',
        '--exclude=./admin/.env.local',
        '--exclude=./admin/.env.production',
        '--exclude=./admin/scripts/dist',
        '--exclude=./admin/coverage',
        '--exclude=./admin/.vitest-cache',
        '--exclude=./Assess',
        '--exclude=./assess',
        '--exclude=./.env',
        '--exclude=./.git*',
        '--exclude=./node_modules',
        '--exclude=./*.tar.gz',
        '--exclude=./*.minisig',
        '--exclude=./*.sha256',
        '-cf', localTar,
        '.',
      ];
      await new Promise<void>((resolve, reject) => {
        const p = spawn('tar', tarArgs, { stdio: ['ignore', 'inherit', 'pipe'] });
        const errChunks: string[] = [];
        p.stderr.on('data', (c) => errChunks.push(c.toString('utf8')));
        p.once('exit', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`local tar exit ${code}: ${errChunks.join('').slice(0, 500)}`));
        });
      });
      const { stat, readFile } = await import('node:fs/promises');
      const tarStat = await stat(localTar);
      onProgress?.(`[admin] local tarball: ${Math.round(tarStat.size / 1024)} KB\n`);
      if (tarStat.size > 100 * 1024 * 1024) {
        throw new Error(
          `local tar is ${tarStat.size} bytes — refusing to upload. Check excludes.`
        );
      }
      // Encode as base64 and stream through ssh.exec stdin. SFTP putFile hit
      // a recurring "Packet length ... exceeds max length" ssh2-protocol error
      // against this particular server; running through exec's text stdin
      // avoids SFTP entirely. 33% size overhead is acceptable at this scale.
      const tarBytes = await readFile(localTar);
      const b64 = tarBytes.toString('base64');
      // --overwrite: on resume the target dir already has files from the
      // previous run; without this GNU tar refuses to overwrite regular files.
      const extract = await ssh.execCommand(
        'base64 -d | tar -xf - --overwrite -C /opt/ff-host-src',
        { stdin: b64 }
      );
      if (extract.code !== 0) {
        throw new Error(
          `remote extract failed (exit ${extract.code}): ${extract.stderr.slice(0, 500) || '(no stderr)'}`
        );
      }
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
      await ssh.execCommand(`rm -f ${remoteTar}`).catch(() => undefined);
    }
    onProgress?.('[admin] upload complete; running vms/bootstrap.sh on host\n');

    // Bearer delivery: write it to a short-lived mode-0600 tmp file on the
    // host, then read it inside the sudo invocation.
    //
    // We cannot use `bash -s <<HEREDOC` + stdin-piped bearer because the
    // heredoc itself becomes bash's stdin — `read API_TOKEN` would get
    // nothing. And we cannot put the bearer on the command line (visible
    // in `ps aux`). File + chmod 600 + rm after read is the safe middle.
    const bearerFile = `/tmp/ff-bearer.${hostId}.${Date.now()}`;
    await ssh.execCommand(
      `umask 077 && cat > ${bearerFile} && chmod 600 ${bearerFile}`,
      { stdin: `${bearer}\n` }
    );

    // ADMIN_EMAIL is forwarded from the admin's .env so certbot registers the
    // operator (not the default admin@example.com) and Let's Encrypt expiry
    // notices actually reach a human. Validated to a conservative charset so
    // it can't break out of the double-quoted shell literal below.
    const rawAdminEmail = (process.env.ADMIN_EMAIL || '').trim();
    // Allow `admin@local` as a known dev default (mirrors the TTY exception
    // in install.sh's prompt_admin_email). Real emails still gated by the
    // RFC-5322-ish regex so we don't forward garbage to certbot.
    const adminEmail =
      rawAdminEmail === 'admin@local'
        ? rawAdminEmail
        : /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/.test(rawAdminEmail)
          ? rawAdminEmail
          : '';
    // v0.0.67 — fail fast when ADMIN_EMAIL is missing from the admin .env.
    // bootstrap.sh exits 2 in this case, which previously surfaced as a
    // cryptic "bootstrap.sh exited 2 / failed_at_step_unknown" with no hint
    // at the cause. The host's /etc/ff-host/env fallback (v0.0.63) only
    // helps re-runs that already populated that file, so the canonical fix
    // is to require the value in the admin .env up front.
    if (!adminEmail) {
      const probe = await ssh.execCommand(
        'sudo -n grep -E "^ADMIN_EMAIL=" /etc/ff-host/env 2>/dev/null || true'
      );
      if (!probe.stdout.trim()) {
        throw new Error(
          'ADMIN_EMAIL is not set in /opt/ff-admin/admin/.env. Bootstrap cannot proceed — ' +
            'add `ADMIN_EMAIL=ops@yourfirm.com` and `systemctl restart ff-admin`, then retry.'
        );
      }
    }
    const adminEmailExport = adminEmail
      ? `export ADMIN_EMAIL="${adminEmail}"`
      : '# ADMIN_EMAIL not set in admin .env — bootstrap.sh will default it';

    // v0.0.59 — license_id beacon. Forward this admin's active license_id to
    // the host so vms/host-heartbeat.sh can phone home with sha256(license_id).
    // The JWT itself never leaves the admin VM. Validated to a conservative
    // charset so it can't break out of the double-quoted shell literal.
    let licenseId = '';
    try {
      const licenseStatus = await getLicenseStatus();
      if (licenseStatus.kind === 'active' || licenseStatus.kind === 'grace' || licenseStatus.kind === 'expired') {
        licenseId = licenseStatus.entitlements.license_id;
      }
    } catch {
      // Bootstrap a host before installing a license is allowed (the gate is
      // at write-API time). Heartbeat will no-op until next bootstrap re-run.
      licenseId = '';
    }
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(licenseId)) {
      licenseId = '';
    }
    const licenseIdExport = licenseId
      ? `export FF_LICENSE_ID="${licenseId}"`
      : '# FF_LICENSE_ID not set — heartbeat will no-op until a license is installed and the host is re-bootstrapped';

    // v0.0.57: defensive strip-restore of chattr +a around bootstrap.sh.
    // Customer host VMs on releases v0.0.18-v0.0.40 ship a bootstrap.sh
    // whose step_dirs runs `chown` after `chattr +a /var/log/ff-host-
    // audit.jsonl` is set. Under `set -e` that chown fails EPERM and
    // aborts before step_nginx_ip_fallback. The strip-restore here lets
    // the old chown succeed during a re-run from admin (e.g. "Resume
    // bootstrap" or autoheal). v0.0.41+ bootstrap.sh has `|| true` on
    // those chown lines, so the strip-restore is a defensive no-op for
    // up-to-date hosts.
    const cmd = [
      'set -e',
      `API_TOKEN=$(cat ${bearerFile})`,
      `rm -f ${bearerFile}`,
      'export API_TOKEN',
      adminEmailExport,
      licenseIdExport,
      'sudo -n chattr -a /var/log/ff-host-audit.jsonl 2>/dev/null || true',
      // sudo --preserve-env is required — sudo's default env_keep strips
      // arbitrary vars even with -E. Forward both secrets the host needs.
      'sudo --preserve-env=API_TOKEN,ADMIN_EMAIL,FF_LICENSE_ID bash /opt/ff-host-src/vms/bootstrap.sh; rc=$?',
      'sudo -n chattr +a /var/log/ff-host-audit.jsonl 2>/dev/null || true',
      'exit $rc',
    ].join('\n');

    const result = await ssh.execCommand(cmd, {
      onStdout: (c) => onProgress?.(c.toString('utf8')),
      onStderr: (c) => onProgress?.(c.toString('utf8')),
    });
    // Best-effort cleanup in case the script exited early before `rm`.
    await ssh.execCommand(`rm -f ${bearerFile}`).catch(() => undefined);

    if (result.code !== 0) {
      throw new Error(
        `bootstrap.sh exited ${result.code}: ${result.stderr.slice(0, 500)}`
      );
    }

    // F-04: pin the host to the exact commit that shipped this source tree.
    // host-api's /self-update refuses to run unless HEAD matches this SHA.
    const expectedCommit = await resolveExpectedCommit(sourceRoot).catch(
      () => null
    );
    if (expectedCommit) {
      const writeRes = await ssh.execCommand(
        'sudo install -m 0644 -o root -g root /dev/stdin /etc/ff-host/expected-commit',
        { stdin: `${expectedCommit}\n` }
      );
      if (writeRes.code !== 0) {
        onProgress?.(
          `[admin] warning: failed to write /etc/ff-host/expected-commit: ${writeRes.stderr}\n`
        );
      } else {
        await prisma.hostVM.update({
          where: { id: hostId },
          data: { expected_commit: expectedCommit },
        });
        onProgress?.(`[admin] pinned expected commit ${expectedCommit}\n`);
      }
    } else {
      onProgress?.('[admin] warning: could not resolve local HEAD commit\n');
    }
  } finally {
    ssh.dispose();
  }

  // Pull the structured step log.
  let log: BootstrapLog = { steps: [] };
  try {
    const raw = await readRemoteFile(hostId, '/var/log/ff-bootstrap.json');
    // v0.0.74 — bootstrap.sh writes JSONL (one object per line), not a single
    // JSON envelope. Parse line-by-line. (BUG-BOOT-4: real fix.) Tolerate
    // blank lines + lines that fail to parse rather than crashing the whole
    // smoke test on a single malformed entry.
    const steps: BootstrapStepLog[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const obj = JSON.parse(trimmed) as { step?: string; status?: string; detail?: string };
        if (obj.step && obj.status) {
          steps.push({
            step: obj.step,
            status: obj.status as BootstrapStepLog['status'],
            details: obj.detail,
          });
        }
      } catch {
        // Skip malformed line; the rest of the log is still useful.
      }
    }
    log = { steps };
  } catch (err) {
    onProgress?.(
      `[admin] warning: could not read /var/log/ff-bootstrap.json: ${(err as Error).message}\n`
    );
  }

  const failedStep = log.steps.find((s) => s.status === 'failed');
  const nextState = failedStep ? `failed_at_step_${failedStep.step}` : 'ok';

  // If bootstrap reported ok, smoke-test the tunnel + host-api capabilities.
  let caps: { renderer_version?: string; supported_schema_versions?: number[] } = {};
  if (!failedStep) {
    try {
      caps = await hostClient.capabilities(hostId);
      onProgress?.(
        `[admin] host-api ok: renderer=${caps.renderer_version} schemas=${(caps.supported_schema_versions ?? []).join(',')}\n`
      );
    } catch (err) {
      onProgress?.(
        `[admin] host-api smoke test failed: ${(err as Error).message}\n`
      );
    }
  }

  await prisma.hostVM.update({
    where: { id: hostId },
    data: {
      bootstrap_state: nextState,
      bootstrap_log_json: log as unknown as object,
      status: failedStep ? 'error' : 'active',
      renderer_version: caps.renderer_version ?? undefined,
      supported_schema_versions: caps.supported_schema_versions ?? undefined,
    },
  });
}

/**
 * F-02: strict allowlist for any string that will be interpolated into a
 * shell command or filename built here (hostname, ssh user, host UUID, git
 * ref). Rejects anything with whitespace, quotes, or shell metacharacters.
 *
 * The live upload path no longer interpolates a repo URL into a shell
 * heredoc — the source tree is scp'd and bootstrap.sh is invoked from the
 * pre-uploaded checkout. This helper defends the remaining interpolations
 * (bearer filename path, cleanup `rm -f`, expected-commit write).
 */
function shellSafe(s: string): string {
  // only allow git-ref and simple path characters
  if (!/^[A-Za-z0-9_\-./:@+]+$/.test(s)) {
    throw new Error(`unsafe shell value: ${JSON.stringify(s)}`);
  }
  return s;
}

/**
 * Return the short or full commit SHA that produced the source tree being
 * uploaded, so we can pin `/etc/ff-host/expected-commit` on the host and
 * later verify self-update refs against it (F-04).
 *
 * Tries, in order:
 *   1. `git -C <root> rev-parse HEAD`
 *   2. `<root>/.ff-commit` (installer may drop this file for non-git installs)
 *
 * Returns null if neither works — the caller degrades to a warning.
 */
async function resolveExpectedCommit(root: string): Promise<string | null> {
  const { spawn } = await import('node:child_process');
  const { readFile } = await import('node:fs/promises');
  const fromGit = await new Promise<string | null>((resolve) => {
    const p = spawn('git', ['-C', root, 'rev-parse', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks: string[] = [];
    p.stdout.on('data', (c) => chunks.push(c.toString('utf8')));
    p.once('error', () => resolve(null));
    p.once('exit', (code) => {
      if (code !== 0) return resolve(null);
      const sha = chunks.join('').trim();
      resolve(/^[0-9a-f]{7,40}$/i.test(sha) ? sha : null);
    });
  });
  if (fromGit) return fromGit;
  try {
    const raw = (await readFile(`${root}/.ff-commit`, 'utf8')).trim();
    return /^[0-9a-f]{7,40}$/i.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

// Dead helpers `validateCloneUrl` / `injectGhToken` were removed when host
// provisioning switched to tar-over-ssh (commit a8f65c9). No clone URL or
// GH_TOKEN is ever propagated to the host VM now.
