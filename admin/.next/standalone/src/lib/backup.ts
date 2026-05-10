import { NodeSSH } from 'node-ssh';
import { spawn } from 'node:child_process';
import { createWriteStream, promises as fs } from 'node:fs';
import { createCipheriv, randomBytes, scryptSync } from 'node:crypto';
import { join } from 'node:path';
import { prisma } from './db';
import { decryptJson, type HostCredentials } from './crypto';
import { audit } from './audit';
import { buildHostVerifier } from './host-key';

/**
 * v0.0.27 — backups encrypted at rest.
 *
 * Re-audit caught: `/var/backups/spv/*.tgz` and the pg_dump live as
 * plaintext on disk. Anyone who reads the admin VM's filesystem (root,
 * compromised init script, snapshot leak) can pull SSH keys, configs,
 * encrypted host bearer tokens, the entire admin DB.
 *
 * v0.0.27 wraps every backup write in AES-256-GCM with a key derived from
 * BACKUP_PASSPHRASE (operator-supplied) via scrypt. Layout per file:
 *
 *   bytes  0..3   'OXBK'  magic
 *   bytes  4..15  random salt (12 bytes)
 *   bytes 16..27  random IV   (12 bytes)
 *   bytes 28..43  GCM auth tag (16 bytes)
 *   bytes 44..end ciphertext (the original tarball / dump)
 *
 * Decrypt with:
 *   node admin/scripts/dist/scripts/backup-decrypt.js <file.enc> > out.tgz
 * (the script prompts for the passphrase, derives via scrypt, returns
 * the plaintext to stdout).
 *
 * Operators who reject any encryption layer (e.g. their backup target is
 * already on full-disk-encrypted storage) can opt out via
 * BACKUP_ENCRYPTION_DISABLED=1. We log a loud warning at audit-time so
 * compliance can spot the override.
 */
const MAGIC = Buffer.from('OXBK', 'utf8');
const SALT_LEN = 12;
const IV_LEN = 12;
const TAG_LEN = 16;
const SCRYPT_KEYLEN = 32;
// v0.0.28 — bumped from 2^14 (16k) to 2^17 (131k) to meet OWASP 2023
// recommendation for password-derived keys. Backup is run once a night,
// so ~200ms of derivation time is invisible. Re-audit HIGH.
const SCRYPT_N = 2 ** 17;
// Node's default maxmem of 32MB is below scrypt(N=2^17, r=8, p=1)'s working
// set (~128MB), so we lift the cap explicitly.
const SCRYPT_MAXMEM = 256 * 1024 * 1024;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, maxmem: SCRYPT_MAXMEM });
}

/** True iff backups should be wrapped with AES-256-GCM. Default ON. */
export function backupEncryptionEnabled(): boolean {
  return process.env.BACKUP_ENCRYPTION_DISABLED !== '1';
}

/**
 * Open a stream-write target for a backup file. Returns either the raw
 * fs WriteStream (encryption disabled) or a pair (cipherStream, finalize)
 * where the cipherStream pipes encrypted bytes into the file and finalize
 * writes the GCM tag once the input EOFs.
 */
type BackupSink = {
  /** stream the caller pipes plaintext into (raw or encrypted). */
  writable: NodeJS.WritableStream;
  /** call after the source EOFs to finalise the on-disk file. */
  finalize: () => Promise<void>;
};
/**
 * v0.0.28 — match the codebase's I-5 AAD invariant for backups too.
 * The AAD binds the ciphertext to (host_id_or_admin_db | basename(file)).
 * Tampering that swaps a backup file from one host to another, or rewrites
 * the on-disk filename, breaks decryption. Re-audit critical: the rest of
 * the codebase enforces AAD via npm run check:security; backups should
 * not be the one place that bypasses that policy.
 */
function openEncryptedBackup(outPath: string, aad: string): BackupSink {
  if (!backupEncryptionEnabled()) {
    // Plain mode (operator opted out).
    const w = createWriteStream(outPath, { mode: 0o600 });
    return {
      writable: w,
      finalize: () =>
        new Promise<void>((resolve, reject) => {
          w.end(() => resolve());
          w.on('error', reject);
        }),
    };
  }
  const passphrase = process.env.BACKUP_PASSPHRASE;
  if (!passphrase || passphrase.length < 16) {
    throw new Error(
      'backup: BACKUP_PASSPHRASE missing or shorter than 16 chars. Generate one with `openssl rand -base64 32` and add to .env, OR opt out with BACKUP_ENCRYPTION_DISABLED=1.',
    );
  }
  // v0.0.34 — refuse to reuse MASTER_SECRET as the backup passphrase. If
  // both leak in the same incident, the attacker has both the DB and the
  // backup. Keep them in disjoint custody (different files, ideally
  // different KMS scopes).
  const master = process.env.MASTER_SECRET;
  if (master && master === passphrase) {
    throw new Error(
      'backup: BACKUP_PASSPHRASE must NOT equal MASTER_SECRET. Use disjoint custody — generate a new passphrase with `openssl rand -base64 32` and back it up to a separate keystore from MASTER_SECRET.',
    );
  }
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const file = createWriteStream(outPath, { mode: 0o600 });
  // Header layout:
  //   MAGIC (4) | salt (12) | iv (12) | tag-placeholder (16) | aad_len (2 BE) | aad | ciphertext
  // The decrypt tool reads salt + iv + tag at fixed offsets, then aad_len
  // and aad before streaming the rest as ciphertext.
  const aadBuf = Buffer.from(aad, 'utf8');
  if (aadBuf.length > 0xffff) throw new Error('backup: AAD too long');
  const aadLenBuf = Buffer.alloc(2);
  aadLenBuf.writeUInt16BE(aadBuf.length, 0);
  file.write(MAGIC);
  file.write(salt);
  file.write(iv);
  file.write(Buffer.alloc(TAG_LEN, 0)); // tag placeholder; rewritten in finalize.
  file.write(aadLenBuf);
  file.write(aadBuf);
  cipher.on('data', (chunk: Buffer) => file.write(chunk));
  return {
    writable: cipher,
    finalize: async () => {
      await new Promise<void>((resolve, reject) => {
        cipher.end();
        cipher.on('end', () => resolve());
        cipher.on('error', reject);
      });
      const tag = cipher.getAuthTag();
      file.end();
      await new Promise<void>((resolve) => file.on('close', () => resolve()));
      const fh = await fs.open(outPath, 'r+');
      try {
        await fh.write(tag, 0, TAG_LEN, MAGIC.length + SALT_LEN + IV_LEN);
      } finally {
        await fh.close();
      }
    },
  };
}

/**
 * Nightly backup puller.
 *
 *   For every host:
 *     ssh host 'tar czf - /var/sites /etc/nginx/sites-enabled'
 *     -> /var/backups/spv/<host_label>/<YYYY-MM-DD>.tgz
 *
 *   Then pg_dump of admin DB into the same parent directory.
 *   7-day retention: delete backups older than 7 days.
 */

const ROOT = process.env.BACKUP_ROOT ?? '/var/backups/spv';
const RETENTION_DAYS = 7;

function today(): string {
  const d = new Date();
  const iso = d.toISOString().slice(0, 10);
  return iso;
}

function sanitizeLabel(label: string): string {
  return label.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 64);
}

export async function backupHost(hostId: string): Promise<string> {
  const host = await prisma.hostVM.findUnique({ where: { id: hostId } });
  if (!host) throw new Error('host not found');
  const creds = decryptJson<HostCredentials>(
    host.encrypted_credentials,
    host.id,
    host.key_version
  );

  // F-07: backup dirs restricted to the owning service user (0700), files 0600.
  const dir = join(ROOT, sanitizeLabel(host.label || host.id));
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const ext = backupEncryptionEnabled() ? '.tgz.enc' : '.tgz';
  const out = join(dir, `${today()}${ext}`);

  const ssh = new NodeSSH();
  // F-01: verify host key on this backup connection as well.
  const gate = await buildHostVerifier(hostId);
  // v0.0.74 — branch on auth_type so password-auth hosts can be backed up too.
  await ssh.connect({
    host: host.ip,
    port: host.ssh_port,
    username: creds.ssh_user,
    ...(creds.auth_type === 'key'
      ? { privateKey: creds.key, tryKeyboard: false }
      : { password: creds.password, tryKeyboard: true }),
    readyTimeout: 20_000,
    hostVerifier: gate.verifier,
  });
  await gate.persist();
  try {
    const conn = (ssh as unknown as { connection: import('ssh2').Client })
      .connection;
    const sink = openEncryptedBackup(out, `host:${hostId}|${today()}.tgz`);
    await new Promise<void>((resolve, reject) => {
      conn.exec(
        "tar czf - /var/sites /etc/nginx/sites-enabled 2>/dev/null",
        (err, stream) => {
          if (err) return reject(err);
          stream.pipe(sink.writable);
          stream.stderr.resume(); // drain
          stream.on('close', () => resolve());
          stream.on('error', reject);
        }
      );
    });
    await sink.finalize();
  } finally {
    ssh.dispose();
  }

  await audit({
    action: 'backup.run',
    targetType: 'host',
    targetId: hostId,
    meta: { out, encrypted: backupEncryptionEnabled() },
  });
  return out;
}

/**
 * Parse a libpq-style DATABASE_URL into the discrete args pg_dump wants, so we
 * can pass the password via PGPASSWORD (env) instead of on argv. Embedding the
 * password in argv exposes it in /proc/<pid>/cmdline and in any audit logger
 * that captures process start lines.
 *
 * Accepts: postgresql://user:pass@host:port/dbname?schema=public[&...]
 */
function parseDatabaseUrl(raw: string): {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
} {
  const url = new URL(raw);
  if (!/^postgres(ql)?:$/.test(url.protocol)) {
    throw new Error(`unsupported DATABASE_URL protocol: ${url.protocol}`);
  }
  const user = decodeURIComponent(url.username || '');
  const password = decodeURIComponent(url.password || '');
  const host = url.hostname || '127.0.0.1';
  const port = url.port || '5432';
  // Path is "/<dbname>" — strip the leading slash.
  const database = decodeURIComponent((url.pathname || '').replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL has no database name');
  return { host, port, user, password, database };
}

export async function backupAdminDb(): Promise<string> {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error('DATABASE_URL not set');
  // P1-5: avoid leaking the password via argv — parse the URL into discrete
  // -h/-p/-U/-d args and pass the password through PGPASSWORD env instead.
  const { host, port, user, password, database } = parseDatabaseUrl(dbUrl);
  // F-07: pg_dump is also restricted to the owning service user.
  const dir = join(ROOT, '_admin_db');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const ext = backupEncryptionEnabled() ? '.sql.gz.enc' : '.sql.gz';
  const out = join(dir, `${today()}${ext}`);
  await new Promise<void>((resolve, reject) => {
    const pgDump = spawn(
      'pg_dump',
      ['-h', host, '-p', port, '-U', user, '-d', database],
      {
        env: { ...process.env, PGPASSWORD: password },
      }
    );
    const gzip = spawn('gzip', ['-9']);
    const sink = openEncryptedBackup(out, `admin_db|${today()}.sql.gz`);
    pgDump.stdout.pipe(gzip.stdin);
    gzip.stdout.pipe(sink.writable);
    let stderr = '';
    pgDump.stderr.on('data', (c) => { stderr += c.toString(); });
    gzip.stderr.on('data', (c) => { stderr += c.toString(); });
    const bail = (err: Error) => reject(new Error(`pg_dump failed: ${err.message}\n${stderr}`));
    pgDump.on('error', bail);
    gzip.on('error', bail);
    pgDump.on('close', (code) => {
      if (code !== 0) reject(new Error(`pg_dump exit ${code}: ${stderr}`));
    });
    gzip.on('close', () => {
      sink.finalize().then(() => resolve(), bail);
    });
  });
  await audit({
    action: 'backup.run',
    targetType: 'admin_db',
    targetId: 'admin_db',
    meta: { out, encrypted: backupEncryptionEnabled() },
  });
  return out;
}

export async function pruneOld(): Promise<number> {
  let removed = 0;
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  async function walk(dir: string) {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        await walk(p);
      } else if (e.isFile()) {
        try {
          const st = await fs.stat(p);
          if (st.mtimeMs < cutoff) {
            await fs.unlink(p);
            removed++;
          }
        } catch {}
      }
    }
  }
  await walk(ROOT);
  return removed;
}

export async function runNightlyBackup(): Promise<void> {
  // F-07: backup root owned by the service user and 0700. The install script
  // already chowns /var/backups/spv to ffadmin; we enforce 0700 here so the
  // mode is right even if an operator recreated the dir manually.
  await fs.mkdir(ROOT, { recursive: true, mode: 0o700 });
  try { await fs.chmod(ROOT, 0o700); } catch { /* best-effort */ }
  const hosts = await prisma.hostVM.findMany({
    where: { status: { in: ['active', 'error'] } },
  });
  for (const h of hosts) {
    try {
      console.log(`[backup] host=${h.label} starting`);
      const out = await backupHost(h.id);
      console.log(`[backup] host=${h.label} wrote ${out}`);
    } catch (err) {
      console.error(
        `[backup] host=${h.label} failed: ${(err as Error).message}`
      );
    }
  }
  try {
    const out = await backupAdminDb();
    console.log(`[backup] admin db wrote ${out}`);
  } catch (err) {
    console.error(`[backup] admin db failed: ${(err as Error).message}`);
  }
  const removed = await pruneOld();
  console.log(`[backup] pruned ${removed} file(s) older than ${RETENTION_DAYS}d`);
}
