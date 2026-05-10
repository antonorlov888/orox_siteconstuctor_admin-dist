#!/usr/bin/env ts-node
/**
 * Stage 2 (v0.2.4) — AAD binding lint.
 *
 * Every encrypt() / decrypt() / encryptJson() / decryptJson() call in
 * admin/src/ MUST pass a non-empty AAD as the 2nd positional argument. The
 * AAD should be bound to the row being (de)serialised — typical values are
 * `host.id`, `user_id`, `payload.uid`, etc.
 *
 * Exit 0 on clean, 1 on any violation. Meant to run from
 * .github/workflows/security-invariants.yml — run manually with:
 *
 *   npm run check:security
 *
 * Scope:
 *   - Walks admin/src/**\/*.ts.
 *   - Ignores the lib that DEFINES encrypt/decrypt (admin/src/lib/crypto.ts)
 *     because those are the signatures, not call sites.
 *   - Ignores type annotations and string literals.
 *
 * Allowed escape hatch for fleet-wide non-per-row blobs: annotate the call
 * line (or the previous line) with a comment containing the marker
 * `aad:'global'`. Use sparingly and document in SECURITY.md.
 */

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

interface Violation {
  file: string;
  line: number;
  snippet: string;
  reason: string;
}

const ROOT = join(__dirname, '..', 'src');
const IGNORE_FILES = new Set([
  // The definitions themselves — not call sites.
  'lib/crypto.ts',
]);

// v0.1.0 — files that are *expected* to call getMasterKeySync() directly:
// the crypto module that wraps it into getEffectiveKek(), and the master
// secret module itself. Anything else trying to read raw MASTER_SECRET is
// a regression on the license-bound KEK plan and gets flagged.
const KEK_LEGITIMATE_CALLERS = new Set([
  'lib/crypto.ts',
  'lib/master-secret.ts',
]);

// Match `encrypt(`, `decrypt(`, `encryptJson(`, `decryptJson(` as identifiers
// followed by an open paren (not preceded by a word char so `recrypt(` etc.
// don't match). We do a per-call parse, not a full AST walk, because the
// shape is small and the false-positive rate is low.
const CALL_RE = /(^|[^A-Za-z0-9_$.])(encrypt|decrypt|encryptJson|decryptJson)\s*\(/g;

// v0.1.0 — flag any direct call to the raw master-key reader outside the
// allowlist above. Forces new code through getEffectiveKek() so v=2 rows
// stay license-bound.
const RAW_MASTER_RE = /(^|[^A-Za-z0-9_$.])getMasterKeySync\s*\(/g;

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else if (p.endsWith('.ts') || p.endsWith('.tsx')) acc.push(p);
  }
  return acc;
}

/** Extract the comma-separated top-level arg list starting at `openIdx` on
 * the rendered source. Returns the args as strings (trimmed) or null when
 * the call is not closed on the same line and we can't safely parse it. */
function extractArgs(src: string, openIdx: number): string[] | null {
  let depth = 0;
  let start = openIdx + 1;
  const args: string[] = [];
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') {
      depth++;
      if (depth === 1) start = i + 1;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) {
        args.push(src.slice(start, i));
        return args.map((a) => a.trim()).filter((a, idx, arr) => !(idx === arr.length - 1 && a === ''));
      }
    } else if (ch === ',' && depth === 1) {
      args.push(src.slice(start, i));
      start = i + 1;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      // skip to end of string literal
      const quote = ch;
      i++;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\') i++;
        i++;
      }
    }
  }
  return null;
}

function isIdentifierLike(s: string): boolean {
  // Strip a wrapping parenthesis pair.
  let x = s.trim();
  while (x.startsWith('(') && x.endsWith(')')) {
    x = x.slice(1, -1).trim();
  }
  // Identifier, identifier.chain, identifier?.chain, identifier ?? fallback
  return /^[A-Za-z_$][A-Za-z0-9_$]*(\s*\??\.\s*[A-Za-z_$][A-Za-z0-9_$]*)*(\s*\?\?\s*[A-Za-z_$'"`][^,]*)?$/.test(
    x
  );
}

function isEmptyish(s: string): boolean {
  const x = s.trim();
  return x === '' || x === '""' || x === "''" || x === '``' || x === 'null' || x === 'undefined';
}

function analyze(file: string): Violation[] {
  const rel = relative(join(__dirname, '..', 'src'), file).replaceAll('\\', '/');
  if (IGNORE_FILES.has(rel)) return [];
  const src = readFileSync(file, 'utf8');
  const lines = src.split('\n');
  const violations: Violation[] = [];

  CALL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CALL_RE.exec(src))) {
    const fnName = m[2];
    // index of '(' is after the match for the function name
    const openIdx = m.index + m[0].length - 1;

    // line number for reporting
    const lineNum = src.slice(0, openIdx).split('\n').length;
    const lineText = lines[lineNum - 1] ?? '';

    // (Imports and type aliases don't end in `(`, so CALL_RE won't match
    // them. Object property assignments like
    // `encrypted_credentials: encryptJson(...)` are REAL calls and are
    // linted normally.)

    // Allow the fleet-wide escape hatch: aad:'global' on this line or the
    // previous line.
    const prev = lines[lineNum - 2] ?? '';
    if (/aad\s*:\s*['"`]global['"`]/.test(lineText) || /aad\s*:\s*['"`]global['"`]/.test(prev)) {
      continue;
    }

    const args = extractArgs(src, openIdx);
    if (args === null) {
      // Couldn't parse — surface as a violation rather than false-negative.
      violations.push({
        file: rel,
        line: lineNum,
        snippet: lineText.trim(),
        reason: `${fnName}(...): unable to parse args; split call across many lines or use a helper.`,
      });
      continue;
    }
    if (args.length < 2) {
      violations.push({
        file: rel,
        line: lineNum,
        snippet: lineText.trim(),
        reason: `${fnName}(...): missing AAD argument.`,
      });
      continue;
    }
    const aad = args[1];
    if (isEmptyish(aad)) {
      violations.push({
        file: rel,
        line: lineNum,
        snippet: lineText.trim(),
        reason: `${fnName}(...): AAD is empty/null/undefined.`,
      });
      continue;
    }
    if (!isIdentifierLike(aad)) {
      violations.push({
        file: rel,
        line: lineNum,
        snippet: lineText.trim(),
        reason: `${fnName}(...): AAD "${aad}" is not an identifier (use host.id, user_id, payload.uid, etc., or mark with 'aad:\\'global\\'' on the line).`,
      });
      continue;
    }
  }

  // v0.1.0 KEK lint — any getMasterKeySync() call outside the allowlist is
  // a violation. Code that needs a KEK should call getEffectiveKek() so v=2
  // rows resolve to the license-bound HKDF key, not raw MASTER_SECRET.
  if (!KEK_LEGITIMATE_CALLERS.has(rel)) {
    RAW_MASTER_RE.lastIndex = 0;
    let mm: RegExpExecArray | null;
    while ((mm = RAW_MASTER_RE.exec(src))) {
      const idx = mm.index + mm[0].length - 1;
      const lineNum = src.slice(0, idx).split('\n').length;
      violations.push({
        file: rel,
        line: lineNum,
        snippet: (lines[lineNum - 1] ?? '').trim(),
        reason:
          'getMasterKeySync(...) called outside lib/crypto.ts / lib/master-secret.ts — ' +
          'use getEffectiveKek(version) instead so v=2 rows resolve to the license-bound HKDF KEK.',
      });
    }
  }
  return violations;
}

function main(): void {
  const files = walk(ROOT).filter((f) => !f.endsWith('.d.ts'));
  const all: Violation[] = [];
  for (const f of files) all.push(...analyze(f));
  if (all.length === 0) {
    // eslint-disable-next-line no-console
    console.log(`[check:security] scanned ${files.length} files — AAD binding OK`);
    process.exit(0);
  }
  // eslint-disable-next-line no-console
  console.error(`[check:security] ${all.length} AAD binding violation(s):\n`);
  for (const v of all) {
    // eslint-disable-next-line no-console
    console.error(`  ${v.file}:${v.line}: ${v.reason}`);
    // eslint-disable-next-line no-console
    console.error(`    ${v.snippet}\n`);
  }
  process.exit(1);
}

main();
