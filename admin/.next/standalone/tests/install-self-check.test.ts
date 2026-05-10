/**
 * P0.5 — install.sh self-check refuses FF_ALLOW_UNVERIFIED on tagged
 * releases. The escape exists only for developer placeholder builds; on a
 * signed customer release verification is mandatory and cannot be bypassed.
 *
 * We exercise this by sed-ing a copy of admin/install.sh as if it had been
 * patched by release.yml (RELEASE_TAG = vX.Y.Z, EXPECTED_SHA256 = real hex)
 * and confirming the bash script refuses to run when FF_ALLOW_UNVERIFIED=1
 * is set.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const INSTALL_SH = resolve(__dirname, '../install.sh');
const HAVE_BASH = spawnSync('bash', ['--version']).status === 0;

function patchInstallSh(opts: { tag: string; tagged: boolean }): string {
  // Mimic release.yml: substitute the four PLACEHOLDER_ tokens (or leave them
  // for "developer build" tests), then compute SHA over the patched-but-
  // pre-stub file (so the SHA matches what self_check sees), THEN replace
  // `main "$@"` with `self_check; exit 0` so the test driver returns after
  // self_check without trying to apt-install anything. The stub replacement
  // happens AFTER hashing so EXPECTED_SHA256 still matches the actual file.
  const src = readFileSync(INSTALL_SH, 'utf8');
  let patched = src;
  if (opts.tagged) {
    // Mirror release.yml: width-locked placeholders. Tarball SHA + commit
    // are substituted with hex of the same byte width as the placeholder
    // so the file size doesn't change.
    patched = patched
      .replace(/PLACEHOLDER_TARBALL_SHA256_PADXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX/g, 'a'.repeat(64))
      .replace(/PLACEHOLDER_RELEASE_TAG/g, opts.tag)
      .replace(/PLACEHOLDER_DIST_REPO/g, 'antonorlov888/orox_siteconstuctor_admin-dist')
      .replace(/PLACEHOLDER_EXPECTED_COMMIT_PADXXXXXXXXX/g, 'a'.repeat(40));
  }
  // Normalise CRLF -> LF first (the file may have Windows line endings on
  // checkout), then stub `main "$@"` so we exit after self_check. We compute
  // the SHA on the FINAL bytes (release-time SHA logic does the same — it
  // only hashes after all sed substitutions are done).
  patched = patched.replace(/\r\n/g, '\n');
  const finalised = patched.replace(/^main "\$@"\s*$/m, 'self_check && echo "self_check OK"');
  // Now the installer-side self_check will compute SHA over `finalised` and
  // compare against EXPECTED_SHA256. So compute hash on `finalised` minus the
  // EXPECTED_SHA256 placeholder, then substitute. This is a chicken-and-egg
  // but solvable: if EXPECTED_SHA256 is fixed-width (PLACEHOLDER_INSTALL_SHA256
  // is 25 chars; SHA-256 hex is 64) the swap changes the byte count. Easier
  // to use a fixed-length pre-stub.
  // For tagged builds, mirror release.yml: hash the file with EXPECTED_SHA256
  // value masked to a constant, then bake that hash into the placeholder.
  // For untagged (developer) builds, leave the placeholder untouched so the
  // runtime self_check enters its placeholder-detection branch.
  let final: string;
  if (opts.tagged) {
    const SHA_MASK = '0'.repeat(64);
    const masked = finalised.replace(
      /EXPECTED_SHA256="PLACEHOLDER_INSTALL_SHA256_PADX{34}"/,
      `EXPECTED_SHA256="${SHA_MASK}"`,
    );
    const hash = createHash('sha256').update(Buffer.from(masked, 'utf8')).digest('hex');
    final = finalised.replace(/PLACEHOLDER_INSTALL_SHA256_PADX{34}/g, hash);
  } else {
    final = finalised;
  }
  const dir = mkdtempSync(join(tmpdir(), 'install-sh-'));
  const path = join(dir, 'install.sh');
  // Write raw bytes (Buffer) so Windows Node doesn't CRLF-translate the LF
  // payload during fs write — that would change byte length and break the
  // SHA self-check we just baked in.
  writeFileSync(path, Buffer.from(final, 'utf8'), { mode: 0o755 });
  return path;
}

function runInstall(installShPath: string, env: Record<string, string>): { code: number | null; stderr: string; stdout: string } {
  const r = spawnSync('bash', [installShPath], { env: { ...process.env, ...env, EUID: '0' }, encoding: 'utf8' });
  return { code: r.status, stderr: r.stderr, stdout: r.stdout };
}

describe.skipIf(!HAVE_BASH)('install.sh self_check — P0.5 hardening', () => {
  it('passes on a tagged release with FF_ALLOW_UNVERIFIED unset', () => {
    const path = patchInstallSh({ tag: 'v0.0.18', tagged: true });
    const r = runInstall(path, {});
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('self_check OK');
  });

  it('REFUSES on a tagged release when FF_ALLOW_UNVERIFIED=1 (P0.5)', () => {
    const path = patchInstallSh({ tag: 'v0.0.18', tagged: true });
    const r = runInstall(path, { FF_ALLOW_UNVERIFIED: '1' });
    expect(r.code).not.toBe(0);
    expect(r.stderr.toLowerCase()).toContain('refused on tagged release');
  });

  it('allows FF_ALLOW_UNVERIFIED=1 on placeholder (developer) build', () => {
    // Use a stubbed-but-unsubstituted install.sh — RELEASE_TAG and
    // EXPECTED_SHA256 stay PLACEHOLDER_*, so the dev escape applies.
    const path = patchInstallSh({ tag: '', tagged: false });
    const r = runInstall(path, { FF_ALLOW_UNVERIFIED: '1' });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('self_check OK');
  });

  it('REFUSES placeholder build without FF_ALLOW_UNVERIFIED', () => {
    const path = patchInstallSh({ tag: '', tagged: false });
    const r = runInstall(path, {});
    expect(r.code).not.toBe(0);
    expect(r.stderr.toLowerCase()).toMatch(/placeholder|refuse/);
  });
});
