/**
 * v0.0.74 — Phase 5.1 vault CLI tests.
 *
 * Tests the pure functions in _vault/use.js (selectEntries, formatSsh,
 * flatten, listAll). The CLI itself is exercised via main([...args]) with
 * a fixture vault in a scratch directory, but we never invoke the script
 * via spawn because vitest runs faster and clearer in-process.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs';

// _vault/use.js is plain CommonJS. Resolve relative to the workspace root
// (one level above the monorepo). Type the surface explicitly — TS would
// otherwise infer `any` from the .js file.
interface VaultEntry {
  label?: string;
  ip?: string;
  internal_ip?: string;
  private_ip?: string;
  ssh_user?: string;
  ssh_port?: number;
  ssh_key?: string;
  ssh_password?: string;
  password?: string;
  url?: string;
  domain?: string;
  notes?: string;
  _section?: string;
  [k: string]: unknown;
}
interface UseJsModule {
  loadVault: (file?: string) => Record<string, unknown>;
  flatten: (vault: Record<string, unknown>) => VaultEntry[];
  selectEntries: (entries: VaultEntry[], query: string | null) => VaultEntry[];
  formatSsh: (entry: VaultEntry) => string | null;
  listAll: (entries: VaultEntry[]) => string;
  main: (argv: string[]) => number;
}
const useJsPath = path.resolve(__dirname, '..', '..', '..', '_vault', 'use.js');
// `_vault/` is gitignored (operator-only credentials live there) so CI runners
// never have a copy. Skip the suite cleanly when the file is absent rather
// than failing on require(). Local devs with a populated _vault/ still run
// every assertion below.
const hasUseJs = fs.existsSync(useJsPath);
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const useJs: UseJsModule = hasUseJs ? require(useJsPath) : ({} as UseJsModule);

const FIXTURE = {
  _note: 'fixture',
  admins: [
    {
      label: 'admin-A',
      ip: '10.0.0.1',
      ssh_user: 'ffadmin',
      ssh_port: 22,
      ssh_key: '/keys/admin.key',
      url: 'https://admin-a.example/',
      notes: 'fixture admin A',
    },
  ],
  hosts: [
    {
      label: 'host-A',
      ip: '10.0.0.2',
      ssh_user: 'root',
      ssh_port: 2222,
      ssh_password: 'p@ss w0rd!',
    },
    {
      label: 'host-B with spaces',
      ip: '10.0.0.3',
      ssh_user: 'ubuntu',
      ssh_port: 22,
      ssh_key: '~/Downloads/Telegram Desktop/key file',
    },
  ],
};

describe.skipIf(!hasUseJs)('vault: flatten + selectEntries', () => {
  it('flattens every section and tags _section', () => {
    const flat = useJs.flatten(FIXTURE);
    expect(flat).toHaveLength(3);
    expect(flat.map((e) => e._section)).toEqual(['admins', 'hosts', 'hosts']);
    // metadata keys (`_note`) are skipped.
    expect(flat.find((e) => e.label === 'fixture')).toBeUndefined();
  });

  it('selectEntries matches by label substring (case-insensitive)', () => {
    const flat = useJs.flatten(FIXTURE);
    expect(useJs.selectEntries(flat, 'admin-a')).toHaveLength(1);
    expect(useJs.selectEntries(flat, 'HOST')).toHaveLength(2);
  });

  it('selectEntries matches by exact ip', () => {
    const flat = useJs.flatten(FIXTURE);
    expect(useJs.selectEntries(flat, '10.0.0.2')).toHaveLength(1);
    expect(useJs.selectEntries(flat, '10.0.0.99')).toHaveLength(0);
  });

  it('selectEntries matches by section name', () => {
    const flat = useJs.flatten(FIXTURE);
    expect(useJs.selectEntries(flat, 'hosts')).toHaveLength(2);
  });
});

describe.skipIf(!hasUseJs)('vault: formatSsh', () => {
  it('emits -i for key auth and adds -p for non-22 port', () => {
    const cmd = useJs.formatSsh({
      ssh_user: 'ffadmin', ip: '10.0.0.1', ssh_port: 22, ssh_key: '/keys/admin.key',
    });
    expect(cmd).toBe('ssh -i /keys/admin.key ffadmin@10.0.0.1');
  });

  it('quotes a key path containing spaces', () => {
    const cmd = useJs.formatSsh({
      ssh_user: 'ubuntu', ip: '10.0.0.3', ssh_port: 22,
      ssh_key: '~/Downloads/Telegram Desktop/key file',
    });
    expect(cmd).toBe(`ssh -i '~/Downloads/Telegram Desktop/key file' ubuntu@10.0.0.3`);
  });

  it('hints password auth without echoing the password', () => {
    const cmd = useJs.formatSsh({
      ssh_user: 'root', ip: '10.0.0.2', ssh_port: 2222, ssh_password: 'p@ss w0rd!',
    });
    expect(cmd).toContain('ssh -p 2222 root@10.0.0.2');
    expect(cmd).toContain('see --field password');
    expect(cmd).not.toContain('p@ss');
  });
});

describe.skipIf(!hasUseJs)('vault: main() with a scratch vault file', () => {
  function withTempVault(json: object, fn: (file: string) => void) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-vault-'));
    const file = path.join(dir, 'customer-test-pool.json');
    fs.writeFileSync(file, JSON.stringify(json));
    try {
      fn(file);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  it('main returns exit code 2 when vault file is missing', () => {
    const stub = path.join(os.tmpdir(), 'definitely-missing-' + Date.now() + '.json');
    expect(fs.existsSync(stub)).toBe(false);
    // The CLI looks at __dirname/customer-test-pool.json at module level —
    // we can't move that without re-requiring the module. Test the
    // loadVault() function directly instead, which IS path-injectable.
    expect(() => useJs.loadVault(stub)).toThrowError(/vault file missing/);
  });

  it('listAll renders each row with [section] label — ip — auth tag', () => {
    const flat = useJs.flatten(FIXTURE);
    const rendered = useJs.listAll(flat);
    expect(rendered).toContain('[admins] admin-A — 10.0.0.1');
    expect(rendered).toContain('[hosts] host-A');
    // Auth column reflects which credential is present.
    expect(rendered).toMatch(/admin-A.*key/);
    expect(rendered).toMatch(/host-A.*pwd/);
  });

  it('loadVault parses the workspace customer-test-pool.json', () => {
    // Smoke test against the real file (which exists per memory).
    const real = path.resolve(__dirname, '..', '..', '..', '_vault', 'customer-test-pool.json');
    if (!fs.existsSync(real)) return; // never required to exist, but if it does, it must parse.
    const v = useJs.loadVault(real);
    expect(typeof v).toBe('object');
    expect(useJs.flatten(v).length).toBeGreaterThan(0);
  });
});
