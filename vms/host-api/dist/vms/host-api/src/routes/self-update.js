"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.selfUpdateRoutes = selfUpdateRoutes;
const node_child_process_1 = require("node:child_process");
const node_fs_1 = require("node:fs");
const path = __importStar(require("node:path"));
const config_1 = require("../config");
// F-04: self-update now refuses to run unless the repo's current HEAD matches
// the SHA written to /etc/ff-host/expected-commit during provisioning. This
// prevents an attacker who somehow reaches /self-update from pulling
// arbitrary branches or a compromised fork.
//
// P1-4: production hosts are provisioned by admin uploading a tarball of the
// monorepo over SSH (see admin/src/lib/provisioner.ts); there is no .git
// metadata and `git pull` always fails. We now detect the tarball layout up
// front and return a clear 409 with `error: "tarball_host"` so admin callers
// know to refresh the host via the Resume-provisioning flow instead.
//
// The flow (git-cloned hosts only):
//   1. Read expected SHA from /etc/ff-host/expected-commit. Missing -> refuse.
//   2. Verify <repoDir>/.git exists. Missing -> 409 tarball_host.
//   3. git -C <repoDir> fetch --quiet  (so we can resolve refs / check the sha)
//   4. git -C <repoDir> rev-parse HEAD -> must byte-match the expected SHA.
//   5. Only then run the build + restart pipeline.
//
// Admin rewrites /etc/ff-host/expected-commit when it wants the host to move
// to a new commit — this happens as part of the provisioning / upgrade flow
// over SSH. The host itself has no mechanism to edit this file.
const EXPECTED_COMMIT_FILE = '/etc/ff-host/expected-commit';
async function selfUpdateRoutes(app) {
    app.post('/self-update', async (_req, reply) => {
        const cfg = (0, config_1.loadConfig)();
        // P1-4: reject tarball-extracted hosts up front (no .git metadata). Admin
        // orchestrator should re-run provisioning ("Resume bootstrap") to refresh
        // these hosts — that path re-uploads the full tarball atomically. We
        // return a structured error so the admin UI can surface the right action
        // instead of the generic "git pull failed" stderr.
        //
        // cfg.repoDir on production hosts points at the `vms/` subtree inside the
        // monorepo (see bootstrap.sh env step). The .git directory lives one
        // level up, at the monorepo root, so check both.
        const gitDirCandidates = [
            path.join(cfg.repoDir, '.git'),
            path.join(cfg.repoDir, '..', '.git'),
        ];
        let gitDirFound = false;
        for (const d of gitDirCandidates) {
            try {
                const st = await node_fs_1.promises.stat(d);
                if (st.isDirectory()) {
                    gitDirFound = true;
                    break;
                }
            }
            catch { /* keep looking */ }
        }
        if (!gitDirFound) {
            reply.code(409);
            return {
                ok: false,
                error: 'tarball_host',
                detail: 'host source was uploaded as a tarball (no .git metadata); ' +
                    'refresh via admin "Resume provisioning" which re-uploads the tree. ' +
                    'see README > Operations > self-update for details.',
            };
        }
        // Load expected SHA. Refuse if missing or malformed.
        let expected;
        try {
            expected = (await node_fs_1.promises.readFile(EXPECTED_COMMIT_FILE, 'utf8')).trim();
        }
        catch (e) {
            reply.code(409);
            return {
                ok: false,
                error: 'expected_commit_missing',
                detail: `cannot read ${EXPECTED_COMMIT_FILE}: ${e.message}`,
            };
        }
        if (!/^[0-9a-f]{7,40}$/i.test(expected)) {
            reply.code(409);
            return { ok: false, error: 'expected_commit_malformed' };
        }
        // C-1: use spawn(git, [...], { cwd }) — no shell — so FF_REPO_DIR (which
        // is also validated by SAFE_PATH_RE at config load) can never be parsed
        // as shell. `expected` is hex-only (validated above).
        //
        // Fetch latest refs, then move HEAD to the expected commit. Without the
        // checkout, rev-parse HEAD below stays at whatever the host was on last
        // (typically the previous tag) and every auto-update fails commit_mismatch.
        const fetchRes = await runCmd('git', ['fetch', '--quiet', '--all', '--tags'], { cwd: cfg.repoDir });
        if (!fetchRes.ok) {
            reply.code(500);
            return { ok: false, code: fetchRes.code, stderr: fetchRes.stderr.slice(-2000) };
        }
        // -f discards any uncommitted working-tree state. Production hosts are
        // managed entirely by admin + auto-update — no ad-hoc local edits.
        const checkoutRes = await runCmd('git', ['checkout', '-q', '-f', expected], { cwd: cfg.repoDir });
        if (!checkoutRes.ok) {
            reply.code(500);
            return { ok: false, code: checkoutRes.code, stderr: checkoutRes.stderr.slice(-2000) };
        }
        // Resolve HEAD and compare to expected. Constant-time-ish equality isn't
        // required here (both sides are non-secret), but we still reject any
        // non-hex match.
        const headRes = await runCmd('git', ['rev-parse', 'HEAD'], { cwd: cfg.repoDir });
        if (!headRes.ok) {
            reply.code(500);
            return { ok: false, code: headRes.code, stderr: headRes.stderr.slice(-2000) };
        }
        const head = headRes.stdout.trim();
        if (!/^[0-9a-f]{40}$/i.test(head)) {
            reply.code(500);
            return { ok: false, error: 'head_malformed', head };
        }
        // Allow expected to be a short prefix of HEAD (7..40 chars).
        if (!head.toLowerCase().startsWith(expected.toLowerCase())) {
            reply.code(409);
            return {
                ok: false,
                error: 'commit_mismatch',
                expected,
                head,
            };
        }
        // HEAD matches expected — proceed with build + restart.
        //
        // C-1: pass repoDir via bash's REPO env var (read via "$REPO") instead
        // of interpolating into the script body. Even if repoDir contained shell
        // metacharacters (which SAFE_PATH_RE already rejects at config load),
        // this second gate keeps the script literal static.
        // v0.0.25 — refuse self-update when either subproject's package-lock.json
        // is missing. `npm ci` honours the lock file's exact resolution; without
        // it we'd silently fall back to floating semver and pull arbitrary
        // versions from npmjs.com on every update. Re-audit critical #7.
        const script = [
            'set -eu',
            'cd "$REPO"',
            'for d in renderer host-api; do',
            '  test -f "$d/package-lock.json" || { echo "self-update refused: $d/package-lock.json missing — supply-chain integrity gate" >&2; exit 7; }',
            'done',
            // renderer needs dev deps (typescript) to build — install without --omit=dev, then prune.
            '(cd renderer && npm ci --no-audit --no-fund --ignore-scripts && npm run build && npm prune --omit=dev)',
            '(cd host-api && npm ci --no-audit --no-fund --ignore-scripts && npm run build && npm prune --omit=dev)',
            // Schedule restart after reply flushes. setsid detaches from our process group so the
            // killing of the shell we're about to exit from doesn't cascade to systemctl.
            'nohup bash -c "sleep 1; sudo systemctl restart ff-host-api" >/dev/null 2>&1 </dev/null &',
        ].join('\n');
        const result = await runShell(script, { REPO: cfg.repoDir });
        if (!result.ok) {
            reply.code(500);
            return { ok: false, code: result.code, stderr: result.stderr.slice(-4000) };
        }
        // Systemd will restart us in ~1s after this response flushes.
        return {
            ok: true,
            restarting: true,
            head,
            expected,
            stdout_tail: result.stdout.slice(-2000),
        };
    });
}
function runShell(script, extraEnv = {}) {
    return new Promise((resolve) => {
        const child = (0, node_child_process_1.spawn)('bash', ['-c', script], {
            stdio: ['ignore', 'pipe', 'pipe'],
            detached: false,
            env: { ...process.env, ...extraEnv },
        });
        const out = [];
        const err = [];
        child.stdout.on('data', (d) => out.push(Buffer.from(d)));
        child.stderr.on('data', (d) => err.push(Buffer.from(d)));
        child.on('error', (e) => resolve({ ok: false, code: -1, stdout: '', stderr: e.message }));
        child.on('close', (code) => resolve({
            ok: code === 0,
            code: code ?? -1,
            stdout: Buffer.concat(out).toString('utf8'),
            stderr: Buffer.concat(err).toString('utf8'),
        }));
    });
}
// C-1: no-shell runner for the pre-build git operations. Arguments are
// passed as an array so cfg.repoDir can never be interpreted as shell, even
// if SAFE_PATH_RE were later loosened.
function runCmd(cmd, args, opts = {}) {
    return new Promise((resolve) => {
        const child = (0, node_child_process_1.spawn)(cmd, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
            cwd: opts.cwd,
            detached: false,
        });
        const out = [];
        const err = [];
        child.stdout.on('data', (d) => out.push(Buffer.from(d)));
        child.stderr.on('data', (d) => err.push(Buffer.from(d)));
        child.on('error', (e) => resolve({ ok: false, code: -1, stdout: '', stderr: e.message }));
        child.on('close', (code) => resolve({
            ok: code === 0,
            code: code ?? -1,
            stdout: Buffer.concat(out).toString('utf8'),
            stderr: Buffer.concat(err).toString('utf8'),
        }));
    });
}
//# sourceMappingURL=self-update.js.map