import { NodeSSH, type Config as NodeSSHConfig } from 'node-ssh';
import { prisma } from './db';
import { decryptJson, type HostCredentials } from './crypto';
import { buildHostVerifier } from './host-key';

export interface SshTargetRow {
  id: string;
  ip: string;
  ssh_port: number;
  encrypted_credentials: string;
  key_version: number;
}

export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Load a host's decrypted SSH config from DB. Never log the result.
 */
export async function loadHostCredentials(hostId: string): Promise<{
  host: SshTargetRow;
  creds: HostCredentials;
}> {
  const host = await prisma.hostVM.findUnique({ where: { id: hostId } });
  if (!host) throw new Error(`host not found: ${hostId}`);
  const creds = decryptJson<HostCredentials>(
    host.encrypted_credentials,
    host.id,
    host.key_version
  );
  return {
    host: {
      id: host.id,
      ip: host.ip,
      ssh_port: host.ssh_port,
      encrypted_credentials: host.encrypted_credentials,
      key_version: host.key_version,
    },
    creds,
  };
}

/**
 * Connect to a host via SSH using decrypted credentials. Caller MUST call
 * `.dispose()` on the returned NodeSSH instance when finished.
 */
export async function connectToHost(hostId: string): Promise<{
  ssh: NodeSSH;
  host: SshTargetRow;
  creds: HostCredentials;
}> {
  const { host, creds } = await loadHostCredentials(hostId);
  const ssh = new NodeSSH();
  // F-01: verify server host key against the fingerprint captured during
  // provisioning (or TOFU-capture it on the very first connect). `buildHost
  // Verifier` returns a sync callback suitable for ssh2's SyncHostVerifier.
  const gate = await buildHostVerifier(hostId);
  // v0.0.74 — branch on auth_type. Older hosts only carry 'key' creds,
  // password is opt-in for VyOS-routed customers. node-ssh handles
  // keyboard-interactive automatically when tryKeyboard=true and password
  // is set.
  const config: NodeSSHConfig = {
    host: host.ip,
    port: host.ssh_port,
    username: creds.ssh_user,
    ...(creds.auth_type === 'key'
      ? { privateKey: creds.key, tryKeyboard: false }
      : { password: creds.password, tryKeyboard: true }),
    readyTimeout: 20000,
    hostVerifier: gate.verifier,
  };
  await ssh.connect(config);
  // persist() is a no-op unless this connect TOFU'd a new fingerprint.
  await gate.persist();
  return { ssh, host, creds };
}

/**
 * Run a single command over SSH. Returns exit code + captured stdout/stderr.
 * Does NOT throw on non-zero exit; caller decides policy.
 *
 * `onData` allows streaming to UI (e.g. during bootstrap).
 */
export async function execOnHost(
  hostId: string,
  command: string,
  onData?: (chunk: string, stream: 'stdout' | 'stderr') => void
): Promise<ExecResult> {
  const { ssh } = await connectToHost(hostId);
  try {
    let stdout = '';
    let stderr = '';
    const result = await ssh.execCommand(command, {
      onStdout: (c) => {
        const s = c.toString('utf8');
        stdout += s;
        onData?.(s, 'stdout');
      },
      onStderr: (c) => {
        const s = c.toString('utf8');
        stderr += s;
        onData?.(s, 'stderr');
      },
    });
    return { code: result.code, stdout, stderr };
  } finally {
    ssh.dispose();
  }
}

/**
 * Download a single remote file to a local buffer. Used for
 * `/var/log/ff-bootstrap.json` after bootstrap.
 */
export async function readRemoteFile(
  hostId: string,
  remotePath: string
): Promise<string> {
  const { ssh } = await connectToHost(hostId);
  try {
    // Many host-side files (bootstrap log, /etc/ff-host/*) are only readable
    // by root or the ff-host system user. The SSH login user is a cloud-init
    // admin with NOPASSWD sudo, so fall back to `sudo -n cat` when a plain
    // cat is denied. NOPASSWD sudo is a provisioning prerequisite, so this
    // stays non-interactive.
    const escaped = shellEscape(remotePath);
    const res = await ssh.execCommand(`cat ${escaped} 2>/dev/null`);
    if (res.code === 0) return res.stdout;
    const sudoRes = await ssh.execCommand(`sudo -n cat ${escaped}`);
    if (sudoRes.code !== 0) {
      throw new Error(
        `readRemoteFile ${remotePath} exit ${sudoRes.code}: ${(sudoRes.stderr || res.stderr).slice(0, 200)}`
      );
    }
    return sudoRes.stdout;
  } finally {
    ssh.dispose();
  }
}

function shellEscape(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}
