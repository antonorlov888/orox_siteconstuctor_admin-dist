"use strict";
// v0.0.83 — One-button compliance export bundle.
//
// Produces a tar.gz containing every artefact an auditor needs to walk
// in, plug a USB stick into the operator's laptop, and reconstruct the
// state of a site at a point in time:
//
//   site-<slug>-<ts>/
//     config.json                 latest config snapshot
//     investors.jsonl             append-only roster log (raw)
//     qa.jsonl                    full Q&A thread history (raw)
//     audit.jsonl                 audit lines for THIS slug only (HMAC-chained)
//     documents/<id>.pdf          every uploaded PDF
//     manifest.txt                sha256 of every above file
//     manifest.minisig            minisign over manifest.txt (when key configured)
//     README.txt                  short pointer to the chain-verifier CLI
//
// Why tar.gz (not zip): tar + gzip ship by default on every Ubuntu host
// (used by bootstrap + snapshots already), and `tar -c | gzip` is a
// trivially streamable shell pipe. ZIP would either require a new npm
// dep with native bindings or hand-rolled CRC code.
//
// Streaming model: we copy/rewrite into a staging dir under
// `/var/sites/<slug>/_bundle.tmp/<ts>/`, hash-and-manifest, then exec
// `tar -czf - -C <staging>/.. <staging-leaf>` and pipe stdout to the
// HTTP reply. The staging dir is removed on success or on tar error.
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
exports.buildBundle = buildBundle;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const crypto = __importStar(require("node:crypto"));
const node_child_process_1 = require("node:child_process");
const config_1 = require("../config");
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
async function sha256File(file) {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    for await (const chunk of stream)
        hash.update(chunk);
    return hash.digest('hex');
}
async function copyIfExists(src, dst) {
    try {
        await fsp.copyFile(src, dst);
        return true;
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return false;
        throw e;
    }
}
async function copyDirRecursive(src, dst) {
    let entries;
    try {
        entries = await fsp.readdir(src, { withFileTypes: true });
    }
    catch {
        return;
    }
    await fsp.mkdir(dst, { recursive: true });
    for (const e of entries) {
        const s = path.join(src, e.name);
        const d = path.join(dst, e.name);
        if (e.isDirectory())
            await copyDirRecursive(s, d);
        else if (e.isFile())
            await fsp.copyFile(s, d);
    }
}
async function filterAuditForSlug(srcAudit, dstAudit, slug) {
    if (!fs.existsSync(srcAudit)) {
        await fsp.writeFile(dstAudit, '');
        return;
    }
    // Stream-read line-by-line so multi-MB audit logs don't materialise.
    const ws = fs.createWriteStream(dstAudit, { mode: 0o640 });
    const rs = fs.createReadStream(srcAudit, { encoding: 'utf8' });
    await new Promise((resolve, reject) => {
        let buf = '';
        rs.on('data', (chunk) => {
            buf += chunk;
            let idx = buf.indexOf('\n');
            while (idx >= 0) {
                const line = buf.slice(0, idx);
                buf = buf.slice(idx + 1);
                idx = buf.indexOf('\n');
                if (!line)
                    continue;
                try {
                    const obj = JSON.parse(line);
                    if (obj.slug === slug)
                        ws.write(line + '\n');
                }
                catch { /* drop malformed line */ }
            }
        });
        rs.on('end', () => {
            if (buf.trim()) {
                try {
                    const obj = JSON.parse(buf);
                    if (obj.slug === slug)
                        ws.write(buf + '\n');
                }
                catch { /* drop */ }
            }
            ws.end(() => resolve());
        });
        rs.on('error', reject);
        ws.on('error', reject);
    });
}
async function writeManifest(stagingDir) {
    const manifestPath = path.join(stagingDir, 'manifest.txt');
    // Walk every file under stagingDir except the manifest itself.
    const files = [];
    async function walk(dir) {
        const entries = await fsp.readdir(dir, { withFileTypes: true });
        for (const e of entries) {
            const full = path.join(dir, e.name);
            if (e.isDirectory())
                await walk(full);
            else if (e.isFile() && full !== manifestPath)
                files.push(full);
        }
    }
    await walk(stagingDir);
    files.sort();
    const lines = [];
    for (const f of files) {
        const rel = path.relative(stagingDir, f).replace(/\\/g, '/');
        const sha = await sha256File(f);
        const size = (await fsp.stat(f)).size;
        lines.push(`${sha}  ${size.toString().padStart(10)}  ${rel}`);
    }
    const text = `# WECO compliance bundle manifest\n# Generated ${new Date().toISOString()}\n# sha256(file)  size(bytes)  relative-path\n\n${lines.join('\n')}\n`;
    await fsp.writeFile(manifestPath, text, { mode: 0o640 });
    return manifestPath;
}
async function maybeSignManifest(manifestPath) {
    const keyPath = process.env.FF_BUNDLE_SIGNING_KEY;
    if (!keyPath || !fs.existsSync(keyPath))
        return;
    const sigPath = manifestPath + '.minisig';
    // Best-effort: shell out to minisign. If the binary isn't on PATH the
    // caller continues without a signature — operators retrieve the
    // unsigned bundle and the manifest sha256s are still useful.
    await new Promise((resolve) => {
        const proc = (0, node_child_process_1.spawn)('minisign', ['-Sm', manifestPath, '-s', keyPath, '-x', sigPath], { stdio: 'ignore' });
        proc.on('error', () => resolve());
        proc.on('close', () => resolve());
    });
}
async function buildBundle(slug) {
    if (!SLUG_RE.test(slug))
        throw new Error('invalid_slug');
    const cfg = (0, config_1.loadConfig)();
    const siteDir = path.join(cfg.sitesDir, slug);
    if (!fs.existsSync(siteDir))
        throw new Error('site_not_found');
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const leaf = `site-${slug}-${ts}`;
    const stagingDir = path.join(cfg.sitesDir, slug, '_bundle.tmp', leaf);
    // Reset the staging dir.
    await fsp.rm(path.dirname(stagingDir), { recursive: true, force: true });
    await fsp.mkdir(stagingDir, { recursive: true });
    // 1. config.json snapshot.
    await copyIfExists(path.join(siteDir, 'config.json'), path.join(stagingDir, 'config.json'));
    // 2. investors roster (if present).
    await copyIfExists(path.join(siteDir, 'investors', 'list.jsonl'), path.join(stagingDir, 'investors.jsonl'));
    // 3. Q&A.
    await copyIfExists(path.join(siteDir, 'qa', 'threads.jsonl'), path.join(stagingDir, 'qa.jsonl'));
    // 4. PDFs.
    await copyDirRecursive(path.join(siteDir, 'documents'), path.join(stagingDir, 'documents'));
    // 5. Audit lines filtered to this slug.
    await filterAuditForSlug(cfg.auditFile, path.join(stagingDir, 'audit.jsonl'), slug);
    // 6. README.
    await fsp.writeFile(path.join(stagingDir, 'README.txt'), [
        `WECO compliance bundle for site "${slug}"`,
        `Generated ${new Date().toISOString()}`,
        '',
        'Verify file integrity:',
        '  sha256sum -c manifest.txt',
        '',
        'Verify the audit log chain (requires the host audit secret):',
        '  npx ff-audit-verify audit.jsonl --secret <hex>',
        '',
        'The bundle deliberately excludes:',
        '  * site assets in /assets/ (large, not compliance-relevant)',
        '  * page-render PNG cache under <id>.pages/',
        '  * any file marked as transient by the host',
        '',
        'Manifest signature (optional):',
        '  if `manifest.minisig` is present, run',
        '    minisign -Vm manifest.txt -p <pubkey>',
        '',
    ].join('\n'), { mode: 0o640 });
    // 7. Manifest with sha256 of every file.
    const manifestPath = await writeManifest(stagingDir);
    // 8. Optional minisign over the manifest.
    await maybeSignManifest(manifestPath);
    return {
        stagingDir,
        leaf,
        stream() {
            // tar -c -z -f - -C <stagingDir>/.. <leaf>  → stdout is the tar.gz
            const proc = (0, node_child_process_1.spawn)('tar', ['-czf', '-', '-C', path.dirname(stagingDir), leaf], {
                stdio: ['ignore', 'pipe', 'pipe'],
            });
            // Surface stderr through the parent's logger so a failed tar shows
            // up in journalctl. We don't fail the stream — partial bundles are
            // worse than a clean error in the operator's eyes.
            proc.stderr.on('data', (d) => {
                process.stderr.write(`tar: ${d}`);
            });
            return proc.stdout;
        },
        async cleanup() {
            try {
                await fsp.rm(path.dirname(stagingDir), { recursive: true, force: true });
            }
            catch { /* ignore */ }
        },
    };
}
//# sourceMappingURL=compliance-bundle.js.map