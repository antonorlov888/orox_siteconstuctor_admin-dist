'use client';

import { useEffect, useRef } from 'react';

/**
 * v0.0.96 (BUG-01..04) — reusable confirmation modal for destructive actions.
 *
 * Replaces native window.confirm() across the admin UI: detach domain,
 * remove host, delete user, reset 2FA. Native confirm is suppressible by
 * the browser (user-gesture rules, popup blockers, mobile WebViews) and
 * ships no warning styling — operators reported in production that
 * destructive deletes fired with no dialog at all.
 *
 * Usage:
 *   <ConfirmDialog
 *     open={open}
 *     title="Remove host?"
 *     body="Site data is NOT touched. The admin's record of this host disappears."
 *     confirmLabel="Remove"
 *     danger
 *     onConfirm={...}
 *     onCancel={...}
 *   />
 *
 * Closes on Escape or backdrop click. Focus is trapped inside the dialog
 * while open and restored to the previously focused element on close.
 */
interface Props {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: Props) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    confirmRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancel();
      }
      if (e.key === 'Tab') {
        const root = dialogRef.current;
        if (!root) return;
        const focusables = root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previouslyFocused.current?.focus?.();
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      role="presentation"
      onClick={busy ? undefined : onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: 16,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        onClick={(e) => e.stopPropagation()}
        style={{
          // v0.0.98 P1 — pre-fix this dialog used `var(--surface, #fff)`. The
          // --surface token is undefined in admin globals.css, so the fallback
          // #fff fired and the *defined* --fg (#e6e8ee, intended for dark
          // backgrounds) rendered as near-white text on white. Every
          // destructive-action confirm in the admin was effectively
          // unreadable (WCAG 1.4.3 fail). Pin to the real defined tokens so
          // the dialog inherits the same dark-card look as the rest of the UI.
          background: 'var(--bg-elev)',
          color: 'var(--fg)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          maxWidth: 480,
          width: '100%',
          padding: 20,
          boxShadow: '0 10px 40px rgba(0,0,0,0.55)',
        }}
      >
        <h3 id="confirm-title" style={{ marginTop: 0, marginBottom: 8 }}>
          {title}
        </h3>
        <p
          id="confirm-body"
          style={{ whiteSpace: 'pre-wrap', marginTop: 0, marginBottom: 16 }}
        >
          {body}
        </p>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            className="btn secondary"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={danger ? 'btn danger' : 'btn'}
            onClick={onConfirm}
            disabled={busy}
            style={
              danger
                ? { background: '#dc2626', color: '#fff', borderColor: '#dc2626' }
                : undefined
            }
          >
            {busy ? '…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
