/**
 * v0.0.98 — shared "operationally usable host" filter.
 *
 * Pre-v0.0.98 every site / domain / dashboard query filtered hosts by
 * `status: 'active'`. That broke the moment auto-update tried (and failed)
 * to push a new release: status flipped to `update_failed`, the host kept
 * serving its last-known-good build, but the operator's `/sites` list and
 * `/sites/new` form went empty — the host was invisible.
 *
 * The fix is to filter on the durable health signal — `bootstrap_state`.
 * If a host has bootstrapped successfully it can serve sites, regardless
 * of whether the most recent update *push* succeeded; the live state is
 * "old version still running" not "broken."
 *
 *   bootstrap_state = 'ok'                → host is usable
 *   bootstrap_state = 'running'           → mid-bootstrap, hide
 *   bootstrap_state.startsWith('failed_') → bootstrap never finished, hide
 *
 * The `status` field is now purely informational ("active" / "provisioning"
 * / "error" / "update_failed") and surfaces in the UI; no admin query gates
 * on it anymore. Keeps the destination green even when the rollout step
 * hits a transient.
 */
export const HOST_USABLE_WHERE = {
  bootstrap_state: 'ok',
} as const;

/** Same shape, but flat so call-sites that already build a where can spread it. */
export const HOST_USABLE_FILTER = HOST_USABLE_WHERE;

/** Imperative form for `if (!hostUsable(host)) return 409;` callers. */
export function hostUsable(host: { bootstrap_state: string }): boolean {
  return host.bootstrap_state === 'ok';
}
