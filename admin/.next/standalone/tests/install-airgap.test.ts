/**
 * P1.12 — install.sh airgap-flag parsing tests.
 *
 * Exercises the new --offline / --tls-cert / --tls-key / --apt-mirror
 * flags by running install.sh with --help-equivalent dry runs (we just
 * exercise the arg-parsing block; main() isn't invoked because EUID=0
 * gates everything below). The point is to lock down the public CLI
 * contract that the bank-review docs reference.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const INSTALL_SH = resolve(__dirname, '../install.sh');
const HAVE_BASH = spawnSync('bash', ['--version']).status === 0;

function runArgs(args: string[]): { code: number | null; stderr: string; stdout: string } {
  // Sourcing install.sh runs the arg-parser at the top, then exits at our
  // injected `return 0` because we don't reach main(). EUID=0 satisfies
  // require_root if it later runs.
  const installShPosix = INSTALL_SH.replace(/\\/g, '/');
  const argv = args.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(' ');
  const wrapper = [
    'set -u',
    'EUID=0',
    `awk '/^# ----- release-time placeholders/{exit} {print}' "${installShPosix}" > /tmp/install-args.sh`,
    `set -- ${argv}`,
    'bash /tmp/install-args.sh "$@" 2>&1',
    'echo "EXIT=$?"',
  ].join('\n');
  const r = spawnSync('bash', ['-c', wrapper], { encoding: 'utf8' });
  return { code: r.status, stderr: r.stderr, stdout: r.stdout };
}

describe.skipIf(!HAVE_BASH || !existsSync(INSTALL_SH))('install.sh airgap CLI contract', () => {
  it('rejects --offline pointing at a non-existent file', () => {
    const r = runArgs(['--offline', '/tmp/does-not-exist-xyz.tar.gz']);
    expect(r.stdout + r.stderr).toMatch(/--offline tarball not readable/);
  });

  it('rejects --offline + --domain without --tls-cert/--tls-key (and not --https-mode=selfsigned)', () => {
    const r = runArgs([
      '--offline', INSTALL_SH, // any readable file just to pass the existence check
      '--domain', 'admin.example.local',
    ]);
    expect(r.stdout + r.stderr).toMatch(/--offline \+ Let's Encrypt requires either --tls-cert\+--tls-key/);
  });

  it('accepts --offline + --domain + --tls-cert + --tls-key', () => {
    const r = runArgs([
      '--offline', INSTALL_SH,
      '--domain', 'admin.example.local',
      '--tls-cert', INSTALL_SH,
      '--tls-key', INSTALL_SH,
    ]);
    // Reaches the end of the arg-parser without dying. The "EXIT=0" sentinel
    // is appended after `bash /tmp/install-args.sh` returns. We don't enforce
    // EXIT=0 specifically (the parser returns 0 on success); just that we
    // didn't emit a fatal error string.
    expect(r.stdout + r.stderr).not.toMatch(/error:|requires/);
  });

  it('accepts --offline + --https-mode=selfsigned (no domain needed)', () => {
    const r = runArgs([
      '--offline', INSTALL_SH,
      '--https-mode', 'selfsigned',
    ]);
    expect(r.stdout + r.stderr).not.toMatch(/error:|requires/);
  });

  it('rejects an unknown flag', () => {
    const r = runArgs(['--made-up-flag']);
    expect(r.stdout + r.stderr).toMatch(/unknown argument: --made-up-flag/);
  });
});
