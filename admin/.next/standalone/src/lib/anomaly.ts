/**
 * v0.0.37 — Anomaly detection rules. Auditor's #14.
 *
 * SCOPE NOTE: customer-side detection. Vendor (NexaXT) has no insight
 * into the customer's traffic; the customer's SIEM is the canonical
 * detection plane (FF_AUDIT_SIEM_URL + correlation rules there). This
 * module is the FIRST line — quick built-in heuristics that fire local
 * `anomaly.*` audit events to alert before the SIEM correlator sees
 * the pattern.
 *
 * Rules implemented:
 *   1. failed_login_burst   — 10+ failed logins from one IP in 60s.
 *   2. bearer_rotation_storm — 5+ host-bearer rotations in 5 min.
 *   3. off_hours_deploy     — site.deploy outside business-hours window
 *      (default 09:00-18:00 UTC, FF_BUSINESS_HOURS_TZ + FF_BUSINESS_HOURS_RANGE).
 *
 * Each rule maintains a rolling-window counter in AnomalyState. Hitting
 * the threshold writes an `anomaly.<name>` audit event (which then
 * forwards to SIEM via the queue). Counters auto-reset on new windows.
 */

import { prisma } from './db';
import { audit } from './audit';

const WINDOW_MS = {
  failed_login_burst: 60 * 1000,
  bearer_rotation_storm: 5 * 60 * 1000,
  off_hours_deploy: 24 * 60 * 60 * 1000,
};
const THRESHOLD = {
  failed_login_burst: 10,
  bearer_rotation_storm: 5,
  off_hours_deploy: 1, // any deploy outside hours fires
};

type Metric = keyof typeof WINDOW_MS;

async function bump(metric: Metric, key: string): Promise<{ count: number; fired: boolean }> {
  const fullKey = `${metric}:${key}`;
  const now = new Date();
  const windowStart = new Date(now.getTime() - WINDOW_MS[metric]);

  const existing = await prisma.anomalyState.findUnique({ where: { key: fullKey } });
  let count: number;
  if (existing && existing.window_start.getTime() > windowStart.getTime()) {
    count = existing.count + 1;
    await prisma.anomalyState.update({
      where: { key: fullKey },
      data: { count, last_event_at: now },
    });
  } else {
    count = 1;
    await prisma.anomalyState.upsert({
      where: { key: fullKey },
      create: {
        key: fullKey,
        metric,
        count,
        window_start: now,
        last_event_at: now,
      },
      update: {
        count,
        window_start: now,
        last_event_at: now,
        fired_at: null,
      },
    });
  }

  if (count >= THRESHOLD[metric]) {
    // Mark fired; the caller emits the anomaly audit event so the SIEM
    // forward also picks it up. Suppress repeated fires within the same
    // window: only return fired=true on the first crossing.
    const cur = await prisma.anomalyState.findUnique({ where: { key: fullKey } });
    if (cur && !cur.fired_at) {
      await prisma.anomalyState.update({
        where: { key: fullKey },
        data: { fired_at: now },
      });
      return { count, fired: true };
    }
  }
  return { count, fired: false };
}

/** Rule 1: fired by the password-step / authorize() path on each
 *  authentication failure with a known-public IP. */
export async function recordFailedLogin(ip: string | null): Promise<void> {
  if (!ip) return;
  const r = await bump('failed_login_burst', ip);
  if (r.fired) {
    await audit({
      ip,
      action: 'login_failed',
      meta: {
        anomaly: 'failed_login_burst',
        count: r.count,
        window_sec: WINDOW_MS.failed_login_burst / 1000,
      },
    });
  }
}

/** Rule 2: fired by host.rotate_credentials. */
export async function recordBearerRotation(actorUserId: string | null): Promise<void> {
  const r = await bump('bearer_rotation_storm', actorUserId ?? 'system');
  if (r.fired) {
    await audit({
      actorUserId,
      action: 'host.rotate_credentials',
      meta: {
        anomaly: 'bearer_rotation_storm',
        count: r.count,
        window_sec: WINDOW_MS.bearer_rotation_storm / 1000,
      },
    });
  }
}

function isOffHours(at: Date): boolean {
  const range = (process.env.FF_BUSINESS_HOURS_RANGE ?? '09:00-18:00').split('-');
  if (range.length !== 2) return false;
  const [startH, startM] = range[0]!.split(':').map(Number);
  const [endH, endM] = range[1]!.split(':').map(Number);
  if (
    startH == null ||
    startM == null ||
    endH == null ||
    endM == null ||
    Number.isNaN(startH) ||
    Number.isNaN(startM) ||
    Number.isNaN(endH) ||
    Number.isNaN(endM)
  )
    return false;
  // Apply optional TZ offset. Default UTC.
  const tz = process.env.FF_BUSINESS_HOURS_TZ ?? 'UTC';
  let utc: Date;
  if (tz === 'UTC') {
    utc = at;
  } else {
    // Best-effort: customer may set FF_BUSINESS_HOURS_TZ_OFFSET=±HH:MM if
    // their TZ doesn't translate via Intl. We avoid a heavy timezone lib
    // here; SIEM-side correlation should be the authoritative check.
    const offset = process.env.FF_BUSINESS_HOURS_TZ_OFFSET ?? '+00:00';
    const sign = offset.startsWith('-') ? -1 : 1;
    const [oH, oM] = offset.replace(/^[+-]/, '').split(':').map(Number);
    const offMs = sign * ((oH ?? 0) * 60 + (oM ?? 0)) * 60 * 1000;
    utc = new Date(at.getTime() + offMs);
  }
  const minutes = utc.getUTCHours() * 60 + utc.getUTCMinutes();
  const startMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;
  return minutes < startMin || minutes >= endMin;
}

/** Rule 3: fired on every site.deploy event. */
export async function recordDeploy(actorUserId: string | null, hostId: string): Promise<void> {
  if (!isOffHours(new Date())) return;
  const r = await bump('off_hours_deploy', `${actorUserId ?? 'system'}:${hostId}`);
  if (r.fired) {
    await audit({
      actorUserId,
      action: 'site.deploy',
      targetType: 'HostVM',
      targetId: hostId,
      meta: {
        anomaly: 'off_hours_deploy',
        business_hours: process.env.FF_BUSINESS_HOURS_RANGE ?? '09:00-18:00',
        tz: process.env.FF_BUSINESS_HOURS_TZ ?? 'UTC',
      },
    });
  }
}

export const _isOffHoursForTest = isOffHours;
