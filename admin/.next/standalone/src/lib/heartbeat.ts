/**
 * Plan H — admin VM heartbeat sender.
 *
 * Every FF_HEARTBEAT_INTERVAL_MS (default 1h) this admin POSTs a small
 * payload to the NexaXT licensing API. The payload is signed by the
 * license JWT (Authorization: Bearer <jwt>) so the server can verify the
 * sender owns a real license, then runs detection rules to spot leaks
 * (multi-host abuse, customer_id mismatch, revoked-license use).
 *
 * Privacy: heartbeat carries license_id + customer_id + a host fingerprint
 * (sha256(/etc/machine-id), opaque to NexaXT) + active host count + build
 * tag. No site content, no user data, no IPs of customers' hosts — the
 * server sees the admin's source IP only, which the operator already
 * exposes via DNS for the admin URL.
 *
 * Failure mode: best-effort. Heartbeat failure NEVER crashes the admin or
 * blocks user actions. Logs at info on success, warn on failure.
 *
 * Disable in dev: FF_HEARTBEAT_DISABLE=1.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';

import { getLicenseTokenRaw } from './license';
import {
  IS_TRIAL_BUILD,
  RELEASE_CUSTOMER_ID,
  RELEASE_TAG,
} from './version';

const DEFAULT_URL = 'https://nexaxt.com/api/weco/host-heartbeat';
const DEFAULT_INTERVAL_MS = 60 * 60 * 1000;       // 1h
const STARTUP_DELAY_MS = 60 * 1000;               // wait 60s after boot before first send
const REQUEST_TIMEOUT_MS = 8 * 1000;
const SCHEMA_VERSION = 2;

let timer: NodeJS.Timeout | null = null;
let started = false;

export interface HeartbeatPayload {
  customer_id: string;
  build_tag: string;
  host_fingerprint: string;
  host_count: number;
  schema_version: number;
  is_trial: boolean;
}

/**
 * Build the payload from on-disk state. Pure-ish — uses fs and prisma
 * so callers can mock those at the import boundary in tests.
 */
export async function buildHeartbeatPayload(): Promise<HeartbeatPayload> {
  return {
    customer_id: RELEASE_CUSTOMER_ID,
    build_tag: RELEASE_TAG,
    host_fingerprint: getHostFingerprint(),
    host_count: await countActiveHosts(),
    schema_version: SCHEMA_VERSION,
    is_trial: IS_TRIAL_BUILD,
  };
}

/**
 * sha256(/etc/machine-id) → 64-char lowercase hex. Stable per Linux install.
 * Falls back to a synthetic per-process id if the file is missing (dev).
 */
export function getHostFingerprint(): string {
  const path = process.env.FF_HEARTBEAT_MACHINE_ID_PATH || '/etc/machine-id';
  try {
    const raw = fs.readFileSync(path, 'utf8').trim();
    if (raw.length > 0) {
      return createHash('sha256').update(raw).digest('hex');
    }
  } catch {
    // fall through to dev fallback
  }
  // Dev fallback — stable across the same hostname so dev runs aren't
  // misclassified as multi-host abuse.
  return createHash('sha256').update(`dev:${os.hostname()}`).digest('hex');
}

async function countActiveHosts(): Promise<number> {
  try {
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient();
    try {
      return await prisma.hostVM.count();
    } finally {
      await prisma.$disconnect();
    }
  } catch {
    return 0;
  }
}

/**
 * Send one heartbeat. Throws on transport failure so callers can decide
 * whether to retry; returns the parsed response body on success.
 */
export async function sendHeartbeatOnce(): Promise<{ status: number; body: string }> {
  const url = process.env.FF_HEARTBEAT_URL?.trim() || DEFAULT_URL;
  const token = getLicenseTokenRaw();
  if (!token) {
    throw new Error('no license token — cannot send heartbeat');
  }
  const payload = await buildHeartbeatPayload();

  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': `ff-admin/${RELEASE_TAG} customer/${RELEASE_CUSTOMER_ID}`,
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const text = await res.text();
    return { status: res.status, body: text };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Run forever — schedule periodic heartbeats. Idempotent: calling twice
 * leaves a single timer running.
 */
export function startHeartbeatScheduler(): void {
  if (started) return;
  if (process.env.FF_HEARTBEAT_DISABLE === '1') {
    console.log('[heartbeat] FF_HEARTBEAT_DISABLE=1 — scheduler off.');
    return;
  }
  const intervalMs = parseInt(
    process.env.FF_HEARTBEAT_INTERVAL_MS || String(DEFAULT_INTERVAL_MS),
    10,
  );
  if (!Number.isFinite(intervalMs) || intervalMs < 60_000) {
    console.warn(
      `[heartbeat] FF_HEARTBEAT_INTERVAL_MS=${process.env.FF_HEARTBEAT_INTERVAL_MS} invalid; using 1h default.`,
    );
  }
  const safeInterval = Number.isFinite(intervalMs) && intervalMs >= 60_000
    ? intervalMs
    : DEFAULT_INTERVAL_MS;

  started = true;
  console.log(`[heartbeat] scheduler armed (interval=${safeInterval}ms, url=${process.env.FF_HEARTBEAT_URL || DEFAULT_URL}).`);

  // First send happens after STARTUP_DELAY_MS so the server is past its
  // license-preload + rekey steps before we start phoning home.
  setTimeout(() => {
    void tickOnce();
    timer = setInterval(() => void tickOnce(), safeInterval);
  }, STARTUP_DELAY_MS);
}

async function tickOnce(): Promise<void> {
  try {
    const { status, body } = await sendHeartbeatOnce();
    if (status >= 200 && status < 300) {
      console.log(`[heartbeat] ${status} ${body.slice(0, 200)}`);
    } else {
      console.warn(`[heartbeat] non-2xx ${status} ${body.slice(0, 200)}`);
    }
  } catch (err) {
    console.warn(`[heartbeat] send failed: ${(err as Error).message}`);
  }
}

/** Test-only: stop the scheduler so tests don't leak timers. */
export function _stopHeartbeatScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  started = false;
}
