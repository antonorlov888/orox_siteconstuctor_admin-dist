/**
 * P1.11 — pure-logic tests for the grant helpers.
 *
 * The DB-touching helpers (canAccessHost, canAccessSite, visibleHostIds,
 * visibleSitesOnHost) are integration-tested in the full E2E suite. Here we
 * lock down the role-bypass invariant which is pure: any superadmin or
 * admin user must short-circuit BEFORE any DB lookup, so an operator-only
 * deployment can't accidentally lose its admins to a buggy grant migration.
 */
import { describe, it, expect } from 'vitest';
import { isFullAccess, type Role } from '../src/lib/grants';

describe('grants — role bypass invariants', () => {
  it('superadmin is full-access', () => {
    expect(isFullAccess('superadmin')).toBe(true);
  });

  it('admin is full-access (back-compat)', () => {
    expect(isFullAccess('admin')).toBe(true);
  });

  it('operator is NOT full-access', () => {
    expect(isFullAccess('operator')).toBe(false);
  });

  it('every Role variant is exhaustively classified', () => {
    // If a new role is added to the union, this exhaustive switch will be a
    // type error — forcing the author to also extend isFullAccess.
    const seen: Record<Role, boolean> = {
      superadmin: isFullAccess('superadmin'),
      admin: isFullAccess('admin'),
      operator: isFullAccess('operator'),
    };
    // Two true (full-access), one false (operator).
    const trues = Object.values(seen).filter(Boolean).length;
    expect(trues).toBe(2);
    expect(seen.operator).toBe(false);
  });
});
