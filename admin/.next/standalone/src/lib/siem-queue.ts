/**
 * v0.0.36 — SIEM forward queue with back-pressure. Auditor's #13.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side. The customer's SIEM (Splunk HEC, Elastic, customer
 *   data lake) is the off-system audit witness. v0.0.30-35 did
 *   fire-and-forget HTTP POST per audit row; if the SIEM was down, the
 *   row was lost from the SIEM perspective even though the on-VM chain
 *   was intact. v0.0.36 adds an in-memory ring buffer with retry +
 *   FF_AUDIT_SIEM_REQUIRED=1 sealed-mode that refuses audit writes when
 *   the queue is full.
 *
 * Capacity:
 *   - Default 1000 in-memory; configurable via FF_AUDIT_SIEM_QUEUE_MAX.
 *   - Retry backoff: 5s, 30s, 2m, 10m, then DROP + log.
 *   - On normal admin restart, the buffer is lost (operator should
 *     also write JSONL to disk for crash recovery — v0.0.37).
 *
 * The queue is NOT meant to replace persistent durable forwarding —
 * customers running banks should configure the SIEM with its own
 * persistent agent (Filebeat, OTel) tailing /var/log/ff-admin/*.log.
 * This queue is the in-process best-effort that closes the
 * fire-and-forget gap.
 */

import { assertNotSsrf } from './ssrf-guard';

interface QueuedEvent {
  body: string;
  attempts: number;
  nextAttemptAt: number;
}

const RETRY_BACKOFFS_MS = [5_000, 30_000, 120_000, 600_000];

class SiemQueue {
  private buf: QueuedEvent[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private inFlight = false;

  capacity(): number {
    const n = Number(process.env.FF_AUDIT_SIEM_QUEUE_MAX ?? 1000);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1000;
  }

  size(): number {
    return this.buf.length;
  }

  isRequired(): boolean {
    return process.env.FF_AUDIT_SIEM_REQUIRED === '1';
  }

  /** Enqueue. Returns false if full and FF_AUDIT_SIEM_REQUIRED=1 (caller should fail audit write). */
  enqueue(body: string): boolean {
    if (this.buf.length >= this.capacity()) {
      if (this.isRequired()) return false;
      // Drop the oldest to make room.
      this.buf.shift();
    }
    this.buf.push({ body, attempts: 0, nextAttemptAt: Date.now() });
    this.scheduleFlush();
    return true;
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushOnce();
    }, 100);
  }

  async flushOnce(): Promise<void> {
    if (this.inFlight) return;
    const url = process.env.FF_AUDIT_SIEM_URL;
    if (!url) return;
    this.inFlight = true;
    try {
      const allowPrivate = process.env.FF_AUDIT_SIEM_ALLOW_PRIVATE === '1';
      const now = Date.now();
      // Pick the oldest event whose next-attempt time has passed.
      const idx = this.buf.findIndex((e) => e.nextAttemptAt <= now);
      if (idx < 0) {
        // Re-arm the timer for the soonest-ready event.
        const soonest = this.buf
          .map((e) => e.nextAttemptAt)
          .sort((a, b) => a - b)[0];
        if (soonest != null) {
          const wait = Math.max(soonest - now, 100);
          this.flushTimer = setTimeout(() => {
            this.flushTimer = null;
            void this.flushOnce();
          }, wait);
        }
        return;
      }
      const ev = this.buf[idx]!;
      try {
        await assertNotSsrf(url, { allowLoopback: allowPrivate });
        const r = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(process.env.FF_AUDIT_SIEM_TOKEN
              ? { authorization: `Splunk ${process.env.FF_AUDIT_SIEM_TOKEN}` }
              : {}),
          },
          body: ev.body,
          signal: AbortSignal.timeout(10_000),
        });
        if (r.ok) {
          this.buf.splice(idx, 1);
        } else {
          throw new Error(`siem returned ${r.status}`);
        }
      } catch (err) {
        ev.attempts++;
        const backoffIdx = Math.min(ev.attempts - 1, RETRY_BACKOFFS_MS.length - 1);
        if (ev.attempts > RETRY_BACKOFFS_MS.length) {
          // Give up.
          console.error(
            'siem-queue: dropped event after retries:',
            (err as Error).message,
          );
          this.buf.splice(idx, 1);
        } else {
          ev.nextAttemptAt = Date.now() + RETRY_BACKOFFS_MS[backoffIdx]!;
        }
      }
    } finally {
      this.inFlight = false;
      if (this.buf.length > 0) this.scheduleFlush();
    }
  }
}

export const siemQueue = new SiemQueue();

/** Test helper: drain the buffer. */
export function _siemQueueClearForTest(): void {
  while (siemQueue.size() > 0) (siemQueue as unknown as { buf: unknown[] }).buf.pop();
}
