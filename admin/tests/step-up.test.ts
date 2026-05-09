/**
 * v0.0.36 — step-up cookie sign + verify + scope.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  signStepUp,
  verifyStepUp,
  requireStepUp,
  isStepUpRequired,
  STEP_UP_COOKIE,
} from '../src/lib/step-up';

describe('step-up', () => {
  let saved: { secret?: string; req?: string };
  beforeEach(() => {
    saved = {
      secret: process.env.NEXTAUTH_SECRET,
      req: process.env.FF_REQUIRE_STEP_UP,
    };
    process.env.NEXTAUTH_SECRET = 'a'.repeat(64);
    delete process.env.FF_REQUIRE_STEP_UP;
  });
  afterEach(() => {
    if (saved.secret === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = saved.secret;
    if (saved.req === undefined) delete process.env.FF_REQUIRE_STEP_UP;
    else process.env.FF_REQUIRE_STEP_UP = saved.req;
  });

  it('sign + verify round-trip', () => {
    const t = signStepUp('u-1', 'destructive');
    const p = verifyStepUp(t);
    expect(p?.uid).toBe('u-1');
    expect(p?.scope).toBe('destructive');
  });

  it('rejects mismatching secret', () => {
    const t = signStepUp('u-1', 'destructive');
    process.env.NEXTAUTH_SECRET = 'b'.repeat(64);
    expect(verifyStepUp(t)).toBeNull();
  });

  it('rejects expired token', () => {
    const orig = Date.now;
    Date.now = () => 0;
    try {
      const t = signStepUp('u-1', 'destructive');
      Date.now = () => 10 * 60 * 1000;
      expect(verifyStepUp(t)).toBeNull();
    } finally {
      Date.now = orig;
    }
  });

  it('isStepUpRequired off by default', () => {
    expect(isStepUpRequired()).toBe(false);
  });

  it('requireStepUp returns null when not required', () => {
    const req = new Request('http://localhost/');
    expect(requireStepUp(req, 'u-1', 'destructive')).toBeNull();
  });

  it('requireStepUp returns 403 when required + no cookie', () => {
    process.env.FF_REQUIRE_STEP_UP = '1';
    const req = new Request('http://localhost/');
    const res = requireStepUp(req, 'u-1', 'destructive');
    expect(res?.status).toBe(403);
  });

  it('requireStepUp accepts a valid cookie', () => {
    process.env.FF_REQUIRE_STEP_UP = '1';
    const t = signStepUp('u-1', 'destructive');
    const req = new Request('http://localhost/', {
      headers: { cookie: `${STEP_UP_COOKIE}=${t}` },
    });
    expect(requireStepUp(req, 'u-1', 'destructive')).toBeNull();
  });

  it('requireStepUp rejects mismatching uid', () => {
    process.env.FF_REQUIRE_STEP_UP = '1';
    const t = signStepUp('u-1', 'destructive');
    const req = new Request('http://localhost/', {
      headers: { cookie: `${STEP_UP_COOKIE}=${t}` },
    });
    const res = requireStepUp(req, 'u-2', 'destructive');
    expect(res?.status).toBe(403);
  });

  it('requireStepUp rejects insufficient scope', () => {
    process.env.FF_REQUIRE_STEP_UP = '1';
    const t = signStepUp('u-1', 'destructive');
    const req = new Request('http://localhost/', {
      headers: { cookie: `${STEP_UP_COOKIE}=${t}` },
    });
    const res = requireStepUp(req, 'u-1', 'admin');
    expect(res?.status).toBe(403);
  });
});
