/**
 * Regression guard: every `sudo -n systemctl …` argv that the admin
 * Next.js routes can spawn MUST have a matching NOPASSWD entry in the
 * canonical sudoers template at admin/sudoers/ff-admin.
 *
 * Background: sudo's command-arg matching is strict — a rule for
 * `systemctl start ff-admin-poll.service` does NOT cover
 * `systemctl start --no-block ff-admin-poll.service`. Mismatches show
 * up at runtime as a password prompt → the spawn returns code != 0 →
 * the API returns "Could not start ff-admin-poll.service" to the
 * operator, even though the unit and binary exist. Customers have hit
 * this on every release that added a new flag without updating the
 * sudoers template; this test now fails the build instead.
 *
 * The list below is the union of every `spawn('sudo', […])` call site
 * in admin/src/app/api and admin/src/lib that targets a privileged
 * binary. When you add a new one, you also add it here AND to
 * admin/sudoers/ff-admin, in the same PR.
 */
import { describe, it, expect } from 'vitest';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

interface Spawn {
  /** Where the spawn lives — used in failure messages. */
  callsite: string;
  /** Argv as the route passes it to spawn(). Excludes the leading
   *  '-n' flag we always pass and the binary itself; we test the full
   *  command line (binary + remaining argv) against sudoers. */
  argv: string[];
}

// Both /bin/systemctl and /usr/bin/systemctl exist on Ubuntu; either
// path is valid in sudoers. We accept a match on EITHER prefix.
const SYSTEMCTL_PREFIXES = ['/bin/systemctl', '/usr/bin/systemctl'];

const ALLOWED_SPAWNS: Spawn[] = [
  // admin/src/app/api/system/update/route.ts
  {
    callsite: 'admin/src/app/api/system/update/route.ts',
    argv: ['systemctl', 'start', '--no-block', 'ff-admin-poll.service'],
  },
  // admin/src/app/api/system/auto-updates/route.ts — three verbs × two units.
  ...['ff-admin-update.timer', 'ff-admin-poll.timer'].flatMap<Spawn>((unit) => [
    {
      callsite: 'admin/src/app/api/system/auto-updates/route.ts',
      argv: ['systemctl', 'enable', '--now', unit],
    },
    {
      callsite: 'admin/src/app/api/system/auto-updates/route.ts',
      argv: ['systemctl', 'disable', '--now', unit],
    },
    {
      callsite: 'admin/src/app/api/system/auto-updates/route.ts',
      argv: ['systemctl', 'is-enabled', unit],
    },
  ]),
];

function normaliseSudoersLine(line: string): string {
  // Strip the leading "<user> ALL=(root) NOPASSWD: " prefix and any
  // trailing comment/whitespace, leaving just the command + argv.
  const stripped = line
    .replace(/^[^#]*NOPASSWD:\s*/, '')
    .replace(/\s*#.*$/, '')
    .trim();
  return stripped;
}

describe('sudoers coverage — every admin spawn(sudo) call has a NOPASSWD rule', () => {
  it('admin/sudoers/ff-admin exists and validates as the source of truth', async () => {
    const template = path.resolve(__dirname, '..', 'sudoers', 'ff-admin');
    const stat = await fsp.stat(template);
    expect(stat.isFile()).toBe(true);
    const txt = await fsp.readFile(template, 'utf8');
    expect(txt).toContain('Defaults:ffadmin !requiretty');
  });

  it.each(ALLOWED_SPAWNS)(
    'argv $argv from $callsite has a NOPASSWD rule',
    async ({ argv, callsite }) => {
      const template = path.resolve(__dirname, '..', 'sudoers', 'ff-admin');
      const txt = await fsp.readFile(template, 'utf8');
      const rules = txt
        .split(/\n+/)
        .filter((l) => /NOPASSWD:/.test(l))
        .map(normaliseSudoersLine);

      // Allowed forms in sudoers: `<binary-path> <rest…>` where binary-path
      // is one of the two systemctl absolute paths. Build candidate strings
      // and check whether ANY matches a sudoers line.
      const candidates = SYSTEMCTL_PREFIXES.map(
        (prefix) => [prefix, ...argv.slice(1)].join(' ')
      );

      const match = rules.some((rule) => candidates.includes(rule));
      expect(
        match,
        `No NOPASSWD rule covers spawn at ${callsite}: argv=${JSON.stringify(argv)}.\n` +
          `Add to admin/sudoers/ff-admin:\n` +
          candidates.map((c) => `  ffadmin ALL=(root) NOPASSWD: ${c}`).join('\n')
      ).toBe(true);
    }
  );
});
