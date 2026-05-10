"use strict";
// Documents subsystem: uploads, tokens, viewer page rendering, search.
//
// ------------------------------------------------------------------------
// Why so many routes for one "view a PDF" feature
// ------------------------------------------------------------------------
// The original plan was the single /pdf-stream endpoint — browser receives
// application/pdf bytes and the browser's native viewer renders. That lost
// "no download" (the native viewer exposes a download button no matter what
// headers we set) so we rebuilt the viewer around server-rendered page PNGs.
// The current flow:
//
//   1. Admin uploads PDF via  PUT /sites/:slug/documents/:id
//        → stored on disk with the ORIGINAL filename (so the UI can show
//          "prospectus.pdf" instead of "6f5a...cd.pdf"). The document's
//          UUID stays in config.json; the physical filename is retrieved
//          via resolveDocumentPath() below.
//
//   2. Visitor clicks a document link  →  opens /_pdf/viewer.html
//
//   3. Viewer JS fetches  GET /sites/:slug/documents/:id/token?purpose=viewer
//        → response:  { token, sid, page_count }
//        → the 'viewer' purpose produces a 5-min multi-use token (vs the
//          legacy 'stream' purpose which is 60s single-use). Multi-use is
//          necessary because the viewer loads page 1, then page 2, then
//          navigates back to page 1 — all with the same token.
//
//   4. Viewer sets <img src="/pdf-page?slug&id&t&sid&p=1">
//        → /pdf-page verifies the token, runs pdftoppm to render that page
//          as PNG, caches to /var/sites/<slug>/documents/<id>.pages/<n>.png
//          so the NEXT request for the same page is a file-read.
//
//   5. (Optional) user types in the search box →
//        → GET /pdf-search?q=… runs pdftotext once per document, writes
//          /var/sites/<slug>/documents/<id>.text/<n>.txt per page, and
//          returns { matches: [{page, snippet}] }.
//
// "No download" is enforced by never handing the raw PDF bytes to the
// browser as a downloadable resource — only PNG page images. Screenshots
// are still possible (unavoidable in any web UI). Bytes-via-DevTools
// extraction is technically possible but requires deliberate effort.
//
// ------------------------------------------------------------------------
// Security gates in order
// ------------------------------------------------------------------------
//   Auth plugin (plugins/auth.ts) whitelists /pdf-stream, /pdf-page,
//     /pdf-search, and the /sites/.../token path for GET — these paths
//     skip bearer auth because public visitors must hit them.
//   refererGate(): rejects requests whose Referer doesn't match one of the
//     site's configured server_name entries (from readConfiguredHosts).
//     If the site has no nginx conf yet (IP-only), the gate accepts any
//     Referer — the signed-token contract is still the real defence.
//   verifyStreamToken(): HS256 signature + exp check + slug/did binding +
//     nonce single-use check (stream only; viewer tokens skip the nonce).
// ------------------------------------------------------------------------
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
exports.documentsRoutes = documentsRoutes;
const crypto = __importStar(require("node:crypto"));
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const node_url_1 = require("node:url");
const node_child_process_1 = require("node:child_process");
const config_1 = require("../config");
const malware_scan_1 = require("../lib/malware-scan");
const store_1 = require("../lib/store");
const pdf_validate_1 = require("../lib/pdf-validate");
const token_1 = require("../lib/token");
const nginx_1 = require("../lib/nginx");
const watermark_1 = require("../lib/watermark");
const audit_1 = require("../lib/audit");
const activity_1 = require("../lib/activity");
const dashboard_1 = require("../lib/dashboard");
// 50 MiB cap for PDFs. Adjust when we have a real number from the product team.
const MAX_PDF_BYTES = 50 * 1024 * 1024;
async function documentsRoutes(app) {
    // PUT PDF
    app.put('/sites/:slug/documents/:id', async (req, reply) => {
        const { slug, id } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        if (!config_1.ID_RE.test(id)) {
            reply.code(400);
            return { error: 'invalid_id' };
        }
        const ct = req.headers['content-type'];
        if (!(0, pdf_validate_1.isPdfContentType)(ct)) {
            reply.code(400);
            return { error: 'content_type_not_pdf', got: ct ?? null };
        }
        const buf = req.body;
        if (!Buffer.isBuffer(buf)) {
            reply.code(400);
            return { error: 'body_not_buffer' };
        }
        if (buf.length === 0) {
            reply.code(400);
            return { error: 'empty_body' };
        }
        if (buf.length > MAX_PDF_BYTES) {
            reply.code(413);
            return { error: 'too_large' };
        }
        if (!(0, pdf_validate_1.hasPdfMagic)(buf)) {
            reply.code(400);
            return { error: 'magic_bytes_not_pdf' };
        }
        // v0.0.38 — optional ClamAV scan + Ghostscript flatten before persisting.
        // FF_REQUIRE_AV=1 (sealed mode) makes a virus hit a hard failure;
        // FF_PDF_FLATTEN=1 re-renders through gs to drop JS/embedded files.
        const processed = await (0, malware_scan_1.processPdfUpload)(buf);
        if (!processed.ok) {
            reply.code(processed.reason === 'malware' ? 422 : 502);
            return {
                error: processed.reason,
                signature: processed.signature ?? null,
            };
        }
        await (0, store_1.ensureSiteDirs)(slug);
        const finalPath = path.join((0, store_1.siteDocumentsDir)(slug), `${id}.pdf`);
        const tmp = finalPath + '.tmp';
        await fsp.writeFile(tmp, processed.bytes, { mode: 0o640 });
        await fsp.rename(tmp, finalPath);
        return {
            ok: true,
            path: finalPath,
            size: processed.bytes.length,
            flattened: processed.flattened,
            scanned: processed.scanned,
        };
    });
    // DELETE PDF
    app.delete('/sites/:slug/documents/:id', async (req, reply) => {
        const { slug, id } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        if (!config_1.ID_RE.test(id)) {
            reply.code(400);
            return { error: 'invalid_id' };
        }
        const target = path.join((0, store_1.siteDocumentsDir)(slug), `${id}.pdf`);
        try {
            await fsp.unlink(target);
        }
        catch (e) {
            if (e.code !== 'ENOENT')
                throw e;
            reply.code(404);
            return { error: 'not_found' };
        }
        return { ok: true };
    });
    // GET signed stream token.
    //
    // BUG A (Stage 3b): this endpoint is now callable two ways:
    //   1. With a valid bearer — used by trusted callers (renderer pre-mint,
    //      admin UI smoke tests). `sid` must be supplied by the caller.
    //   2. Without a bearer — the public PDF viewer running in the visitor's
    //      browser on `/_pdf/viewer.html`. In that mode we enforce the same
    //      Referer gate as `/pdf-stream` (see below) and auto-generate a
    //      `sid` if the caller didn't supply one. The issued token still
    //      uses the same 60s TTL + single-use nonce contract.
    //
    // The auth plugin (plugins/auth.ts) whitelists this exact path so the
    // request reaches us without a bearer; the Referer gate here is the real
    // one, mirroring the /pdf-stream handler below.
    app.get('/sites/:slug/documents/:id/token', async (req, reply) => {
        const { slug, id } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        if (!config_1.ID_RE.test(id)) {
            reply.code(400);
            return { error: 'invalid_id' };
        }
        // Resolve the actual filename from the site's config. Admin's upload
        // flow preserves the original filename (e.g. "prospectus.pdf"), so we
        // can't synthesize "<id>.pdf" and expect the file to exist. Legacy
        // fallback to "<id>.pdf" is kept for backward-compat with pre-3b hosts.
        const target = resolveDocumentPath(slug, id);
        if (!target) {
            reply.code(404);
            return { error: 'not_found' };
        }
        // Is the caller authenticated via bearer? If yes (and the auth plugin
        // has validated it for us), skip the Referer gate. If no, enforce it.
        const hdr = req.headers['authorization'];
        const authed = typeof hdr === 'string' && hdr.startsWith('Bearer ');
        if (!authed) {
            const gate = refererGate(req, reply, slug);
            if (!gate.ok)
                return gate.body;
        }
        let sid = (req.query?.sid || '').toString();
        if (!sid) {
            // Browser-side callers don't set this; fabricate a session id so the
            // existing signStreamToken contract (which binds sid into the claims)
            // still has a value to bind. The viewer uses the same sid for its
            // subsequent /pdf-stream fetch — we don't actually verify sid on the
            // stream side, it's purely a per-session identifier.
            sid = crypto.randomBytes(16).toString('hex');
        }
        if (sid.length < 8 || sid.length > 128) {
            reply.code(400);
            return { error: 'missing_or_bad_sid' };
        }
        // Viewer session: multi-use token + also reply with page count so the
        // image-based viewer knows how many Prev/Next positions exist without
        // a separate request.
        const purposeRaw = (req.query?.purpose || '').toString();
        const purpose = purposeRaw === 'viewer' ? 'viewer' : 'stream';
        // v0.0.77 — bind viewer identity into the token when watermarking
        // is on. ipMasked is computed from req.ip; viewer_email is taken
        // from the trusted bearer caller (admin pre-mint with a session
        // email), or from ?viewer_email= ONLY when allow_preview_as is on
        // for the site. Public visitors get 'anonymous@<ipMasked>'.
        const sec = readDocSecurity(slug);
        const ipMasked = (0, watermark_1.maskIp)(req.ip);
        let viewerEmail;
        if (sec.mode !== 'off') {
            const requested = (req.query?.viewer_email || '').toString().trim();
            // RFC 5321 maximum address length. Cap BEFORE running the regex
            // so a pathological 100KB string can't drag the regex engine into
            // backtracking land (defense-in-depth even though the pattern is
            // linear today).
            if (requested.length > 254) {
                reply.code(400);
                return { error: 'invalid_viewer_email' };
            }
            if (authed) {
                // Trusted caller (admin tunnel) — accept whatever they pass.
                viewerEmail = requested || `operator@${ipMasked}`;
            }
            else if (requested && sec.allowPreviewAs && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requested)) {
                // Public preview-as is opt-in per site; only accept well-formed emails.
                viewerEmail = requested;
            }
            else {
                viewerEmail = `anonymous@${ipMasked}`;
            }
        }
        const signed = (0, token_1.signStreamToken)(slug, id, sid, purpose, {
            email: viewerEmail,
            ipMasked: sec.mode !== 'off' ? ipMasked : undefined,
            watermark: sec.mode,
        });
        if (purpose === 'viewer') {
            const pageCount = await countPdfPages(target).catch(() => 0);
            return { ...signed, sid, purpose, page_count: pageCount, watermark_mode: sec.mode };
        }
        return { ...signed, sid, watermark_mode: sec.mode };
    });
    // Render a single page as PNG. Token must be a 'viewer' purpose token
    // (multi-use within 5 min TTL). Uses poppler-utils (pdftoppm) under the
    // hood; cached per-page on first render to /var/sites/<slug>/documents/<id>.pages/<n>.png.
    app.get('/pdf-page', async (req, reply) => {
        const slugQ = req.query?.slug;
        const id = req.query?.id;
        const t = req.query?.t;
        const pStr = req.query?.p;
        if (!slugQ || !id || !t || !pStr) {
            reply.code(400);
            return { error: 'missing_params' };
        }
        if (!config_1.SLUG_RE.test(slugQ) || !config_1.ID_RE.test(id)) {
            reply.code(400);
            return { error: 'invalid_slug_or_id' };
        }
        const pageNum = parseInt(pStr, 10);
        if (!Number.isFinite(pageNum) || pageNum < 1 || pageNum > 5000) {
            reply.code(400);
            return { error: 'bad_page' };
        }
        const slug = slugQ;
        const gate = refererGate(req, reply, slug);
        if (!gate.ok)
            return gate.body;
        const v = (0, token_1.verifyStreamToken)(t, { slug, documentId: id });
        if (!v.ok) {
            reply.code(403);
            return { error: `token_${v.error}` };
        }
        if ((v.claims.purpose ?? 'stream') !== 'viewer') {
            reply.code(403);
            return { error: 'wrong_purpose' };
        }
        const src = resolveDocumentPath(slug, id);
        if (!src) {
            reply.code(404);
            return { error: 'not_found' };
        }
        const cacheDir = path.join((0, store_1.siteDocumentsDir)(slug), `${id}.pages`);
        const basePath = path.join(cacheDir, `${pageNum}.png`);
        // v0.0.77 — when the token carries a watermark mode, compose the base
        // PNG (cached site-wide) with a per-viewer overlay (cached briefly per
        // viewerHash). The overlay is keyed off claims.wm/.ve/.vip — pinned in
        // the token at mint time so rotating the site's mode mid-session never
        // serves a stale unwatermarked frame.
        const wmMode = (v.claims.wm ?? 'off');
        const sec = readDocSecurity(slug);
        // Defence in depth: even if a stale token says 'off' but the site is
        // now 'corner', we honour the *current* site setting. The reverse —
        // token says 'corner' but site flipped to 'off' — also forces watermark,
        // because the operator's intent at mint time was to watermark.
        const effectiveMode = wmMode === 'off' && sec.mode !== 'off' ? sec.mode :
            wmMode !== 'off' ? wmMode :
                'off';
        let serveFrom = basePath;
        // Render the base PNG if missing (covers both watermarked + plain paths).
        if (!fs.existsSync(basePath)) {
            await fsp.mkdir(cacheDir, { recursive: true });
            const outPrefix = path.join(cacheDir, `p${pageNum}`);
            try {
                await runCmd('pdftoppm', [
                    '-r', '144',
                    '-f', String(pageNum), '-l', String(pageNum),
                    '-png',
                    src,
                    outPrefix,
                ]);
            }
            catch (e) {
                req.log.error({ err: e, src, pageNum }, 'pdftoppm failed');
                reply.code(500);
                return { error: 'render_failed' };
            }
            const produced = (await fsp.readdir(cacheDir)).find((f) => f.startsWith(`p${pageNum}-`) && f.endsWith('.png'));
            if (!produced) {
                reply.code(500);
                return { error: 'render_missing_output' };
            }
            await fsp.rename(path.join(cacheDir, produced), basePath);
        }
        if (effectiveMode !== 'off') {
            const email = v.claims.ve || `anonymous@${(0, watermark_1.maskIp)(req.ip)}`;
            const ipMasked = v.claims.vip || (0, watermark_1.maskIp)(req.ip);
            const ts = new Date().toISOString();
            const spec = {
                email,
                ipMasked,
                ts,
                mode: effectiveMode,
                color: sec.color,
                // v0.0.118 — operator-supplied caption suffix.
                customText: sec.customText,
            };
            const vh = (0, watermark_1.viewerHash)(spec);
            const wmPath = (0, watermark_1.watermarkCachePath)((0, store_1.siteDocumentsDir)(slug), id, pageNum, vh);
            // Per-viewer cache: 60-second TTL. If the file is older than that we
            // treat it as a miss so the timestamp on the overlay stays fresh.
            let stale = true;
            try {
                const st = await fsp.stat(wmPath);
                stale = (Date.now() - st.mtimeMs) / 1000 > 60;
                if (!stale)
                    serveFrom = wmPath;
            }
            catch { /* stale */ }
            if (stale) {
                try {
                    await (0, watermark_1.applyWatermark)(basePath, wmPath, spec);
                    serveFrom = wmPath;
                }
                catch (e) {
                    req.log.error({ err: e, basePath, wmPath, mode: effectiveMode }, 'watermark apply failed');
                    reply.code(500);
                    return { error: 'watermark_failed' };
                }
            }
            // Best-effort GC of stale per-viewer caches under <id>.pages/wm.
            // Runs at most once per request; failure is non-fatal.
            const wmRoot = path.join((0, store_1.siteDocumentsDir)(slug), `${id}.pages`, 'wm');
            (0, watermark_1.pruneViewerCache)(wmRoot, 120).catch(() => { });
        }
        const st = await fsp.stat(serveFrom);
        reply.header('Content-Type', 'image/png');
        reply.header('Content-Length', String(st.size));
        // Watermarked frames must NOT be cached by intermediaries — they
        // include the viewer's email + a fresh timestamp.
        reply.header('Cache-Control', effectiveMode === 'off' ? 'private, max-age=300' : 'private, no-store, max-age=0');
        reply.header('X-Content-Type-Options', 'nosniff');
        return reply.send(fs.createReadStream(serveFrom));
    });
    // v0.4.1 — PDF in-page text search. Uses `pdftotext` (same poppler-utils
    // package that powers /pdf-page) to extract per-page plain text on first
    // query, then caches on disk at
    // /var/sites/<slug>/documents/<id>.text/<n>.txt. Subsequent queries hit
    // v0.0.78 — viewer event ingest. The PDF.js viewer fires three event
    // types (pdf_view_started / pdf_view_finished / pdf_page_dwell) at
    // page-load, page-unload, and page-change respectively. Body is a small
    // JSON object; no token mint needed because the request carries the
    // *viewer* token (already bound to slug + doc + sid) issued by
    // /sites/:slug/documents/:id/token. Auth shape:
    //   * viewer token in body (multi-use, 5min TTL)
    //   * Referer gate against the site's nginx server_names
    //   * payload validated as a closed shape — no extra fields stored.
    app.post('/sites/:slug/documents/:id/event', async (req, reply) => {
        const { slug, id } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        if (!config_1.ID_RE.test(id)) {
            reply.code(400);
            return { error: 'invalid_id' };
        }
        // No bearer here either — public viewer beacons. Referer gate stays.
        const gate = refererGate(req, reply, slug);
        if (!gate.ok)
            return gate.body;
        const body = (req.body || {});
        const t = body.t;
        if (!t || typeof t !== 'string') {
            reply.code(400);
            return { error: 'missing_token' };
        }
        const v = (0, token_1.verifyStreamToken)(t, { slug, documentId: id });
        if (!v.ok) {
            reply.code(403);
            return { error: `token_${v.error}` };
        }
        if ((v.claims.purpose ?? 'stream') !== 'viewer') {
            reply.code(403);
            return { error: 'wrong_purpose' };
        }
        const type = body.type;
        if (type !== 'pdf_view_started' && type !== 'pdf_view_finished' && type !== 'pdf_page_dwell') {
            reply.code(400);
            return { error: 'invalid_event_type' };
        }
        let page;
        let dwell;
        if (type === 'pdf_page_dwell') {
            page = typeof body.page === 'number' ? Math.floor(body.page) : NaN;
            dwell = typeof body.dwell_ms === 'number' ? Math.floor(body.dwell_ms) : NaN;
            if (!Number.isFinite(page) || page < 1 || page > 5000) {
                reply.code(400);
                return { error: 'bad_page' };
            }
            if (!Number.isFinite(dwell) || dwell < 0 || dwell > 60 * 60 * 1000) {
                reply.code(400);
                return { error: 'bad_dwell_ms' };
            }
        }
        (0, audit_1.audit)({
            ts: new Date().toISOString(),
            route: `POST /sites/:slug/documents/:id/event`,
            slug,
            actor_ip: req.ip || 'unknown',
            status: 200,
            event_type: type,
            document_id: id,
            session_id: v.claims.sid,
            viewer_email: v.claims.ve,
            viewer_ip_masked: v.claims.vip || (0, watermark_1.maskIp)(req.ip),
            page,
            dwell_ms: dwell,
        });
        reply.code(204);
        return reply.send();
    });
    // v0.0.84 — admin-only site dashboard stats. Bearer-protected. Aggregates
    // /var/log/ff-host-audit.jsonl into per-day visitor counts, top routes,
    // status buckets, and last-deploy timestamp.
    app.get('/sites/:slug/dashboard', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        try {
            const stats = await (0, dashboard_1.aggregateDashboard)(slug);
            reply.header('Cache-Control', 'private, no-store');
            return stats;
        }
        catch (e) {
            reply.code(500);
            return { error: e.message };
        }
    });
    // v0.0.78 — admin-only activity readback. Bearer-protected; the auth
    // plugin enforces this because the path doesn't match the public viewer
    // whitelist. Returns one DocumentActivity per document seen, sorted by
    // session count. `format=csv` returns a flat CSV instead of JSON.
    app.get('/sites/:slug/activity', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const filter = { slug };
        const docId = req.query?.document_id;
        if (docId) {
            if (!config_1.ID_RE.test(docId)) {
                reply.code(400);
                return { error: 'invalid_id' };
            }
            filter.documentId = docId;
        }
        const since = req.query?.since;
        if (since && !Number.isNaN(Date.parse(since)))
            filter.since = since;
        const rows = await (0, activity_1.aggregateActivity)(filter);
        if (req.query?.format === 'csv') {
            reply.header('Content-Type', 'text/csv; charset=utf-8');
            reply.header('Cache-Control', 'private, no-store');
            return reply.send((0, activity_1.activityToCsv)(rows));
        }
        reply.header('Cache-Control', 'private, no-store');
        return { documents: rows };
    });
    // the cache. Search is case-insensitive substring (min length 2) so there
    // are no regex / Unicode complications; returns at most one match per
    // page with ±40 char context around the hit.
    //
    // Auth shape mirrors /pdf-page: 'viewer' purpose token, Referer gate, no
    // bearer — the auth plugin whitelists this path.
    app.get('/pdf-search', async (req, reply) => {
        const slugQ = req.query?.slug;
        const id = req.query?.id;
        const t = req.query?.t;
        const q = (req.query?.q ?? '').toString();
        if (!slugQ || !id || !t) {
            reply.code(400);
            return { error: 'missing_params' };
        }
        if (!config_1.SLUG_RE.test(slugQ) || !config_1.ID_RE.test(id)) {
            reply.code(400);
            return { error: 'invalid_slug_or_id' };
        }
        // Min length 2 so single-letter typos don't invoke pdftotext.
        if (q.length < 2) {
            reply.code(400);
            return { error: 'query_too_short' };
        }
        // Hard cap the query length so we don't waste work on nonsense input.
        if (q.length > 200) {
            reply.code(400);
            return { error: 'query_too_long' };
        }
        const slug = slugQ;
        const gate = refererGate(req, reply, slug);
        if (!gate.ok)
            return gate.body;
        const v = (0, token_1.verifyStreamToken)(t, { slug, documentId: id });
        if (!v.ok) {
            reply.code(403);
            return { error: `token_${v.error}` };
        }
        if ((v.claims.purpose ?? 'stream') !== 'viewer') {
            reply.code(403);
            return { error: 'wrong_purpose' };
        }
        const src = resolveDocumentPath(slug, id);
        if (!src) {
            reply.code(404);
            return { error: 'not_found' };
        }
        let pages;
        try {
            pages = await loadOrExtractText(slug, id, src);
        }
        catch (e) {
            req.log.error({ err: e, src }, 'pdftotext failed');
            reply.code(500);
            return { error: 'extract_failed' };
        }
        const needle = q.toLowerCase();
        const matches = [];
        for (let i = 0; i < pages.length; i++) {
            const hay = pages[i] ?? '';
            const hayLower = hay.toLowerCase();
            const hit = hayLower.indexOf(needle);
            if (hit < 0)
                continue;
            matches.push({ page: i + 1, snippet: buildSnippet(hay, hit, q.length) });
        }
        reply.header('Cache-Control', 'private, max-age=60');
        reply.header('X-Content-Type-Options', 'nosniff');
        return { matches };
    });
    // Public streaming endpoint — no bearer. Gated by signed token + Referer.
    // This route MUST be reachable via nginx on the public site for PDF.js viewer.
    app.get('/pdf-stream', async (req, reply) => {
        const t = req.query?.t;
        const id = req.query?.id;
        const slugQ = req.query?.slug;
        if (!t || !id) {
            reply.code(400);
            return { error: 'missing_params' };
        }
        if (!config_1.ID_RE.test(id)) {
            reply.code(400);
            return { error: 'invalid_id' };
        }
        // Resolve slug from the query param (set by the viewer); if missing,
        // fall back to matching the Referer host against our configured sites.
        const cfg = (0, config_1.loadConfig)();
        let slug = '';
        if (slugQ && config_1.SLUG_RE.test(slugQ))
            slug = slugQ;
        if (!slug) {
            const referer = req.headers['referer'] || '';
            let refHostNoPort = '';
            try {
                refHostNoPort = new node_url_1.URL(referer).host.toLowerCase().split(':')[0];
            }
            catch { /* malformed */ }
            if (refHostNoPort) {
                try {
                    const dirs = await fsp.readdir(cfg.sitesDir);
                    for (const d of dirs) {
                        if (!config_1.SLUG_RE.test(d))
                            continue;
                        const hosts = (0, nginx_1.readConfiguredHosts)(d).map((h) => h.toLowerCase());
                        if (hosts.includes(refHostNoPort)) {
                            slug = d;
                            break;
                        }
                    }
                }
                catch { /* ignore */ }
            }
        }
        if (!slug) {
            reply.code(403);
            return { error: 'slug_not_resolved' };
        }
        const gate = refererGate(req, reply, slug);
        if (!gate.ok)
            return gate.body;
        const v = (0, token_1.verifyStreamToken)(t, { slug, documentId: id });
        if (!v.ok) {
            reply.code(403);
            return { error: `token_${v.error}` };
        }
        // v0.0.77 — when watermarking is on for the site, the raw PDF must
        // never leave the host. The viewer is the only legitimate consumer
        // and it uses /pdf-page (which composites a per-viewer overlay).
        // 403 watermark_required is the cue for the viewer to fall back to
        // page-image mode.
        //
        // v0.0.118 — operator opt-in: per-row `allow_download` overrides
        // the watermark gate. Trade-off is explicit and documented in the
        // admin UI: the LP gets a downloadable un-stamped PDF that can
        // be re-shared. Operators turn it on per row when the document
        // is non-confidential (e.g. public deal-deck, regulatory filing).
        const sec = readDocSecurity(slug);
        const allowDownload = readDocAllowDownload(slug, id);
        if (sec.mode !== 'off' && !allowDownload) {
            reply.code(403);
            return { error: 'watermark_required', mode: sec.mode };
        }
        const target = resolveDocumentPath(slug, id);
        if (!target) {
            reply.code(404);
            return { error: 'not_found' };
        }
        let stat;
        try {
            stat = await fsp.stat(target);
        }
        catch {
            reply.code(404);
            return { error: 'not_found' };
        }
        reply.header('Content-Type', 'application/pdf');
        reply.header('Content-Length', String(stat.size));
        // v0.0.118 — `allow_download` flips the disposition to
        // attachment so the browser saves the file under its
        // configured-title.pdf. Without the flag we keep the inline
        // viewer behaviour.
        const disposition = allowDownload ? 'attachment' : 'inline';
        reply.header('Content-Disposition', `${disposition}; filename="${id}.pdf"`);
        reply.header('Cache-Control', 'private, no-store, max-age=0');
        reply.header('Pragma', 'no-cache');
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Referrer-Policy', 'same-origin');
        return reply.send(fs.createReadStream(target));
    });
}
/**
 * v0.4.1 — load (or extract + cache on first miss) the per-page plain-text
 * copy of a PDF used by /pdf-search. Cache layout mirrors the /pdf-page
 * PNG cache: one file per page under
 * `/var/sites/<slug>/documents/<id>.text/<n>.txt`.
 *
 * pdftotext uses ASCII form-feed (`\f`) to separate pages when reading
 * from stdin/stdout with the `-` sink, so we split on form-feed and
 * normalise. If the cache dir already has the expected per-page files,
 * we skip the spawn entirely.
 */
async function loadOrExtractText(slug, id, src) {
    const cacheDir = path.join((0, store_1.siteDocumentsDir)(slug), `${id}.text`);
    // Cache hit? Any existing .txt files win — we trust the on-disk extract
    // because the PDF bytes are immutable for a given <id>.pdf.
    try {
        const entries = (await fsp.readdir(cacheDir))
            .filter((f) => /^\d+\.txt$/.test(f));
        if (entries.length > 0) {
            const pages = [];
            // Read every page slot up to the highest cached index so a hole
            // (e.g. page 3 empty) still lines up with its page number.
            const highest = entries
                .map((f) => parseInt(f.replace('.txt', ''), 10))
                .reduce((a, b) => Math.max(a, b), 0);
            for (let i = 1; i <= highest; i++) {
                try {
                    pages.push(await fsp.readFile(path.join(cacheDir, `${i}.txt`), 'utf8'));
                }
                catch {
                    pages.push('');
                }
            }
            return pages;
        }
    }
    catch { /* cache miss — extract */ }
    // Extract. `-layout` preserves column order which gives better snippets
    // than the default prose reflow; stdout (`-`) avoids a tmp file on disk.
    // 200MB stdout cap (maxBuffer equiv) isn't a flag on spawn — we rely on
    // the 50 MiB PDF cap above to keep output reasonable.
    const out = await runCmdCaptureStdout('pdftotext', ['-layout', src, '-']);
    const pages = out.split('\f');
    // pdftotext appends a final "\f" so the last split entry is "" — drop
    // it if the PDF ended on a page boundary, keep it if there was trailing
    // content without a form-feed (unusual but possible).
    if (pages.length > 0 && pages[pages.length - 1] === '')
        pages.pop();
    await fsp.mkdir(cacheDir, { recursive: true });
    await Promise.all(pages.map((text, i) => fsp.writeFile(path.join(cacheDir, `${i + 1}.txt`), text, { mode: 0o640 })));
    return pages;
}
/**
 * v0.4.1 — build a ±40-character context snippet around a search hit.
 * Collapses any internal whitespace (newlines, multi-space runs from
 * pdftotext `-layout`) to single spaces so the viewer panel reads
 * naturally. Prefixes/suffixes "…" only when the snippet is truncated.
 */
function buildSnippet(haystack, hit, matchLen) {
    const PAD = 40;
    const start = Math.max(0, hit - PAD);
    const end = Math.min(haystack.length, hit + matchLen + PAD);
    const core = haystack.slice(start, end).replace(/\s+/g, ' ').trim();
    const prefix = start > 0 ? '…' : '';
    const suffix = end < haystack.length ? '…' : '';
    return prefix + core + suffix;
}
/** Run a command with args, resolve with captured stdout. No shell. */
function runCmdCaptureStdout(cmd, args) {
    return new Promise((resolve, reject) => {
        const p = (0, node_child_process_1.spawn)(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        const outs = [];
        const errs = [];
        p.stdout.on('data', (d) => outs.push(Buffer.from(d)));
        p.stderr.on('data', (d) => errs.push(Buffer.from(d)));
        p.on('error', reject);
        p.on('close', (code) => {
            if (code === 0)
                resolve(Buffer.concat(outs).toString('utf8'));
            else
                reject(new Error(`${cmd} exited ${code}: ${Buffer.concat(errs).toString().slice(0, 400)}`));
        });
    });
}
/** Run a command with args, reject on non-zero exit. No shell. */
function runCmd(cmd, args) {
    return new Promise((resolve, reject) => {
        const p = (0, node_child_process_1.spawn)(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        const errs = [];
        p.stderr.on('data', (d) => errs.push(Buffer.from(d)));
        p.on('error', reject);
        p.on('close', (code) => {
            if (code === 0)
                resolve();
            else
                reject(new Error(`${cmd} exited ${code}: ${Buffer.concat(errs).toString().slice(0, 400)}`));
        });
    });
}
/** Ask pdfinfo for the page count. Returns 0 on any failure. */
function countPdfPages(pdfPath) {
    return new Promise((resolve) => {
        const p = (0, node_child_process_1.spawn)('pdfinfo', [pdfPath], { stdio: ['ignore', 'pipe', 'pipe'] });
        const out = [];
        p.stdout.on('data', (d) => out.push(Buffer.from(d)));
        p.on('error', () => resolve(0));
        p.on('close', () => {
            const text = Buffer.concat(out).toString();
            const m = /^Pages:\s+(\d+)/m.exec(text);
            resolve(m ? parseInt(m[1], 10) : 0);
        });
    });
}
/**
 * Resolve a document ID to its on-disk path.
 *
 * Admin's upload flow preserves the original filename (so UI shows
 * "prospectus.pdf", not "abc-123.pdf"). The rendered HTML links carry the
 * document's UUID; here we look up that UUID in the site's config.json and
 * return the `file_ref` it points at. Fallback to `<id>.pdf` keeps the
 * older renderer/host-api contract working for sites that never upgraded.
 *
 * Returns null if the document isn't in the config, or the resolved file
 * doesn't exist, or the resolved path escapes the site's documents dir.
 */
/**
 * v0.0.77 — read the per-site watermark configuration from
 * /var/sites/<slug>/config.json. Tolerates missing keys, missing files,
 * malformed JSON; falls back to mode='off'. Never throws.
 */
function readDocSecurity(slug) {
    const cfg = (0, config_1.loadConfig)();
    const configJson = path.join(cfg.sitesDir, slug, 'config.json');
    try {
        const raw = fs.readFileSync(configJson, 'utf8');
        const data = JSON.parse(raw);
        const ds = data.document_security || {};
        const mode = ds.watermark_mode === 'corner' || ds.watermark_mode === 'compliance' ? ds.watermark_mode : 'off';
        return {
            mode,
            color: typeof ds.watermark_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(ds.watermark_color) ? ds.watermark_color : undefined,
            allowPreviewAs: ds.allow_preview_as === true,
            customText: typeof ds.watermark_text === 'string' && ds.watermark_text.trim() !== '' ? ds.watermark_text : undefined,
        };
    }
    catch {
        return { mode: 'off', allowPreviewAs: false };
    }
}
/**
 * v0.0.118 — read the `allow_download` flag for a single document row.
 * Walks every `documents` block in the site config and matches by row
 * id; returns false when the row is missing, the flag is unset, or
 * config can't be read. False is the safe default — operator must
 * opt in per-row.
 */
function readDocAllowDownload(slug, documentId) {
    const cfg = (0, config_1.loadConfig)();
    const configJson = path.join(cfg.sitesDir, slug, 'config.json');
    try {
        const raw = fs.readFileSync(configJson, 'utf8');
        const data = JSON.parse(raw);
        const blocks = Array.isArray(data.blocks) ? data.blocks : [];
        for (const b of blocks) {
            if (b?.type !== 'documents')
                continue;
            const rows = Array.isArray(b.rows) ? b.rows : [];
            for (const r of rows) {
                if (r?.id === documentId)
                    return r.allow_download === true;
            }
        }
    }
    catch { /* fall through to default */ }
    return false;
}
function resolveDocumentPath(slug, id) {
    const cfg = (0, config_1.loadConfig)();
    const siteDir = path.join(cfg.sitesDir, slug);
    const configJson = path.join(siteDir, 'config.json');
    const docsDir = (0, store_1.siteDocumentsDir)(slug);
    // Try the config first — the authoritative source of truth.
    try {
        const raw = fs.readFileSync(configJson, 'utf8');
        const cfgData = JSON.parse(raw);
        for (const b of cfgData.blocks ?? []) {
            if (b.type !== 'documents' || !Array.isArray(b.rows))
                continue;
            for (const r of b.rows) {
                if (r.id !== id)
                    continue;
                const ref = r.file_ref;
                if (typeof ref !== 'string' || !ref)
                    break;
                // Only accept refs that live under this site's documents dir —
                // rejecting absolute paths outside it or directory traversal.
                const abs = path.isAbsolute(ref) ? ref : path.join(docsDir, ref);
                const resolved = path.resolve(abs);
                const docsDirResolved = path.resolve(docsDir);
                if (!resolved.startsWith(docsDirResolved + path.sep) && resolved !== docsDirResolved) {
                    return null;
                }
                if (fs.existsSync(resolved))
                    return resolved;
                break;
            }
        }
    }
    catch { /* fall through to legacy */ }
    // Legacy fallback: <id>.pdf. Kept so old sites that haven't been re-
    // deployed since the pre-3b renderer still work.
    const legacy = path.join(docsDir, `${id}.pdf`);
    if (fs.existsSync(legacy))
        return legacy;
    return null;
}
/**
 * Shared Referer gate used by the public token-mint + stream endpoints.
 * Requires a non-empty, parseable Referer; if the slug has an nginx conf
 * with server_name entries, the Referer host must match one of them.
 * Returns `{ ok: true }` on pass, or `{ ok: false, body }` where `body`
 * is the already-coded error payload (the caller should `return` it).
 */
function refererGate(req, reply, slug) {
    const referer = req.headers['referer'] || '';
    if (!referer) {
        reply.code(403);
        return { ok: false, body: { error: 'no_referer' } };
    }
    let refHostNoPort = '';
    try {
        refHostNoPort = new node_url_1.URL(referer).host.toLowerCase().split(':')[0];
    }
    catch { /* malformed */ }
    if (!refHostNoPort) {
        reply.code(403);
        return { ok: false, body: { error: 'bad_referer' } };
    }
    // If nginx conf lists server_names, Referer host MUST match one of them
    // OR the request's own Host header. The self-Host branch lets the
    // operator preview a domain-attached site by IP (e.g. before DNS has
    // propagated, or for LAN access) without accepting arbitrary cross-
    // origin Referers — the visitor still has to actually be hitting the
    // host VM itself, not embedded from another origin.
    //
    // Pre-iter-3 (B15): the self-Host fallback only applied when hosts.length=0
    // (no domain attached), so visiting by IP after attaching a domain
    // returned 403 referer_host_mismatch on every PDF token mint. Customers
    // hit this whenever they bookmarked the host's IP URL or were testing
    // pre-DNS-propagation. Now: self-Host is a permitted Referer in both
    // branches, but the cross-origin defence stays intact.
    //
    // M-6: previously the no-domains branch accepted ANY Referer, which
    // defeated the gate's purpose — kept fixed; the self-Host comparison
    // is the floor.
    const hosts = (0, nginx_1.readConfiguredHosts)(slug).map((h) => h.toLowerCase());
    const selfHost = (req.headers['host'] || '')
        .toLowerCase()
        .split(':')[0];
    const allowed = new Set(hosts);
    if (selfHost)
        allowed.add(selfHost);
    if (allowed.size === 0 || !allowed.has(refHostNoPort)) {
        reply.code(403);
        return {
            ok: false,
            body: { error: hosts.length > 0 ? 'referer_host_mismatch' : 'referer_host_mismatch' },
        };
    }
    return { ok: true };
}
//# sourceMappingURL=documents.js.map