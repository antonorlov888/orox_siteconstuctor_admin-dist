import { recentFailures } from '@/lib/update-queue';

/**
 * Stage 1: red banner on the dashboard that surfaces recent auto-update
 * failures. The authoritative "did the update work?" signal lives in the
 * AuditEvent table; we read the last 24h of
 *   update.failed | update.rolled_back | update.host_partial_failure
 * rows and show the most recent one. Partial failures (admin succeeded,
 * host(s) failed) are yellow; hard failures are red.
 *
 * Rendered server-side, no client JS — a plain div + styles we already have
 * in globals.css (`.card`, `.dim`, `.small`). The banner is silent when
 * there are no failures.
 *
 * Stage 3a note: `update.host_rollout_skipped` is explicitly NOT in the
 * failure set. Zero-active-host fleets are a normal operational state, not
 * a partial failure — the banner stays silent for them.
 */

const LOOKBACK_MS = 24 * 60 * 60 * 1000;

export async function UpdateFailureBanner() {
  const events = await recentFailures(LOOKBACK_MS).catch(() => []);
  if (!events.length) return null;

  const hasHard = events.some(
    (e) => e.action === 'update.failed' || e.action === 'update.rolled_back'
  );
  const tone = hasHard ? 'err' : 'pending';
  const bg = hasHard ? 'rgba(220, 38, 38, 0.08)' : 'rgba(234, 179, 8, 0.08)';
  const border = hasHard ? '#dc2626' : '#eab308';

  const latest = events[0]!;
  const meta = (latest.meta_json ?? {}) as Record<string, unknown>;
  const tag = typeof meta.tag === 'string' ? meta.tag : '(unknown tag)';
  const errorText = typeof meta.error === 'string' ? meta.error : '';

  return (
    <div
      role="alert"
      className="card"
      style={{
        borderLeft: `4px solid ${border}`,
        background: bg,
        marginBottom: 16,
      }}
    >
      <div className="row" style={{ alignItems: 'center', gap: 8 }}>
        <strong style={{ color: border }}>
          {actionLabel(latest.action)}: {tag}
        </strong>
        <span className="small dim">
          {formatTimestamp(latest.created_at)}
        </span>
        <span className="spacer" />
        <span className={`badge ${tone}`}>{events.length} in 24h</span>
      </div>
      {errorText && (
        <p className="small dim" style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>
          {errorText.slice(0, 500)}
        </p>
      )}
      <p className="small dim" style={{ marginTop: 8 }}>
        See the Audit log for full history; re-run the update after fixing the
        underlying cause.
      </p>
    </div>
  );
}

function actionLabel(action: string): string {
  switch (action) {
    case 'update.failed': return 'Auto-update failed';
    case 'update.rolled_back': return 'Auto-update rolled back';
    case 'update.host_partial_failure': return 'Host rollout partially failed';
    default: return 'Auto-update issue';
  }
}

function formatTimestamp(d: Date): string {
  try {
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return String(d);
  }
}
