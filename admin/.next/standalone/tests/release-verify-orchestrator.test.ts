/**
 * v0.0.88 — release-verify orchestrator contract.
 *
 *   1. Each agent module exports the documented Agent shape (id, label,
 *      run()) so the orchestrator can iterate them.
 *   2. Agent IDs are unique and form A..G in order (the workflow log
 *      lines and CHANGELOG reference these letters).
 *   3. Dry-mode run for every agent returns one of {pass, fail, skip}
 *      and never throws — the orchestrator's catch-all is only there
 *      for crashes, not for normal failures.
 *
 * The actual per-agent assertions live inside each agent module. This
 * test pins the *runner* contract.
 */
import { describe, it, expect } from 'vitest';
import * as os from 'node:os';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { agentA } from '../../harness/agents/A-install';
import { agentB } from '../../harness/agents/B-add-host-key';
import { agentC } from '../../harness/agents/C-add-host-password';
import { agentD } from '../../harness/agents/D-site-cycle';
import { agentE } from '../../harness/agents/E-domain';
import { agentF } from '../../harness/agents/F-acl';
import { agentG } from '../../harness/agents/G-auto-update';

const ALL = [agentA, agentB, agentC, agentD, agentE, agentF, agentG];

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-vrf-'));

describe('release-verify orchestrator', () => {
  it('exposes seven agents A..G in order', () => {
    expect(ALL.map((a) => a.id)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  });

  it('every agent has id + label + run()', () => {
    for (const a of ALL) {
      expect(typeof a.id).toBe('string');
      expect(typeof a.label).toBe('string');
      expect(typeof a.run).toBe('function');
    }
  });

  it('IDs are unique', () => {
    const set = new Set(ALL.map((a) => a.id));
    expect(set.size).toBe(ALL.length);
  });

  it('dry-mode run returns a pass / fail / skip status (never throws)', async () => {
    for (const a of ALL) {
      const r = await a.run({ mode: 'dry', workDir });
      expect(['pass', 'fail', 'skip']).toContain(r.status);
      expect(typeof r.summary).toBe('string');
      expect(typeof r.duration_ms).toBe('number');
    }
  });

  it('agent A passes against the current admin/install.sh', async () => {
    const r = await agentA.run({ mode: 'dry', workDir });
    expect(r.status).toBe('pass');
  });

  it('agent B passes against the current admin/src/app/api/hosts/route.ts', async () => {
    const r = await agentB.run({ mode: 'dry', workDir });
    expect(r.status).toBe('pass');
  });

  it('agent C passes against the current tunnel.ts + provisioner.ts', async () => {
    const r = await agentC.run({ mode: 'dry', workDir });
    expect(r.status).toBe('pass');
  });

  it('agent F passes against the current grant-guard.ts + grants.test.ts', async () => {
    const r = await agentF.run({ mode: 'dry', workDir });
    expect(r.status).toBe('pass');
  });
});
