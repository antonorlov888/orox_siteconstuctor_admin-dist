import { createServer, type Server, type Socket } from 'node:net';
import { randomInt } from 'node:crypto';
import { Client as SSH2Client } from 'ssh2';
import { prisma } from './db';
import { decryptJson, type HostCredentials } from './crypto';
import { buildHostVerifier } from './host-key';

/**
 * Manages SSH local port-forwards (`ssh -L <local>:127.0.0.1:3001 host`) so
 * that the admin reaches host-api at `http://127.0.0.1:<local>/…` instead of
 * going over the public Internet.
 *
 * Hard architectural constraint: admin NEVER makes an outbound request to the
 * host's public IP on port 3001. All host-api traffic traverses SSH.
 *
 * Phase 1 strategy: one open tunnel per host, kept warm. If the tunnel dies
 * (network blip, host restart) the next `getTunnel()` rebuilds it. Idle
 * tunnels are reaped after `IDLE_MS`.
 */

const HOST_API_PORT = 3001;
const IDLE_MS = 5 * 60_000;

interface Tunnel {
  hostId: string;
  localPort: number;
  server: Server;
  client: SSH2Client;
  lastUsed: number;
  closed: boolean;
}

const tunnels = new Map<string, Tunnel>();

/** Acquire (or build) a tunnel for a host; returns local port to dial. */
export async function getTunnel(hostId: string): Promise<{ port: number }> {
  const existing = tunnels.get(hostId);
  if (existing && !existing.closed) {
    existing.lastUsed = Date.now();
    return { port: existing.localPort };
  }
  const t = await openTunnel(hostId);
  tunnels.set(hostId, t);
  scheduleReaper();
  return { port: t.localPort };
}

/** Close + remove a tunnel. */
export function closeTunnel(hostId: string): void {
  const t = tunnels.get(hostId);
  if (!t) return;
  t.closed = true;
  try { t.server.close(); } catch {}
  try { t.client.end(); } catch {}
  tunnels.delete(hostId);
}

/** Close every tunnel (used on process shutdown). */
export function closeAll(): void {
  for (const id of Array.from(tunnels.keys())) closeTunnel(id);
}

async function openTunnel(hostId: string): Promise<Tunnel> {
  const host = await prisma.hostVM.findUnique({ where: { id: hostId } });
  if (!host) throw new Error(`host not found: ${hostId}`);
  const creds = decryptJson<HostCredentials>(
    host.encrypted_credentials,
    host.id,
    host.key_version
  );

  // F-01: host-key verify. Fail closed on mismatch; TOFU-capture on first use.
  const gate = await buildHostVerifier(hostId);
  const client = new SSH2Client();
  // v0.0.74 — for password auth, ssh2 emits 'keyboard-interactive' when the
  // server advertises that method (instead of plain password). Handle it by
  // replying with the stored password on every prompt. For key auth this
  // listener is harmless (never fires).
  if (creds.auth_type === 'password') {
    const pw = creds.password;
    client.on('keyboard-interactive', (_name, _instr, _lang, prompts, finish) => {
      finish(prompts.map(() => pw));
    });
  }
  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    client.once('error', onError);
    client.once('ready', () => {
      client.removeListener('error', onError);
      resolve();
    });
    const authOpts =
      creds.auth_type === 'key'
        ? { privateKey: creds.key }
        : { password: creds.password, tryKeyboard: true };
    client.connect({
      host: host.ip,
      port: host.ssh_port,
      username: creds.ssh_user,
      ...authOpts,
      readyTimeout: 20000,
      keepaliveInterval: 30000,
      hostVerifier: gate.verifier,
    });
  });
  await gate.persist();

  const localPort = await pickFreePort();
  const server = createServer((socket: Socket) => {
    client.forwardOut(
      '127.0.0.1',
      localPort,
      '127.0.0.1',
      HOST_API_PORT,
      (err, stream) => {
        if (err) {
          socket.destroy();
          return;
        }
        socket.pipe(stream).pipe(socket);
        socket.on('error', () => stream.end());
        stream.on('error', () => socket.destroy());
      }
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(localPort, '127.0.0.1', () => resolve());
  });

  const tunnel: Tunnel = {
    hostId,
    localPort,
    server,
    client,
    lastUsed: Date.now(),
    closed: false,
  };

  client.on('close', () => {
    tunnel.closed = true;
    try { server.close(); } catch {}
    tunnels.delete(hostId);
  });

  return tunnel;
}

async function pickFreePort(): Promise<number> {
  // Random high port; fall back to ephemeral by letting the OS choose via :0
  // and then reading it back, but for a forward we want a known number.
  // Try a few random ports and bind-test; 3 attempts is plenty in practice.
  for (let i = 0; i < 8; i++) {
    const p = 20000 + randomInt(0, 40000);
    const ok = await tryBind(p);
    if (ok) return p;
  }
  // Last resort: ask OS for :0.
  return await new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      s.close();
      if (addr && typeof addr === 'object') resolve(addr.port);
      else reject(new Error('could not obtain ephemeral port'));
    });
  });
}

async function tryBind(port: number): Promise<boolean> {
  return await new Promise((resolve) => {
    const s = createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => {
      s.close(() => resolve(true));
    });
  });
}

let reaperTimer: NodeJS.Timeout | null = null;
function scheduleReaper() {
  if (reaperTimer) return;
  reaperTimer = setInterval(() => {
    const now = Date.now();
    for (const [id, t] of tunnels.entries()) {
      if (now - t.lastUsed > IDLE_MS) {
        closeTunnel(id);
      }
    }
    if (tunnels.size === 0 && reaperTimer) {
      clearInterval(reaperTimer);
      reaperTimer = null;
    }
  }, 60_000);
  if (reaperTimer.unref) reaperTimer.unref();
}
