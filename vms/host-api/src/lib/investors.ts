// v0.0.80 — per-site investor list.
//
// Storage: /var/sites/<slug>/investors/list.jsonl
//   * append-only event log; each line is { type: 'add'|'remove', email, ts }
//   * current set is the reduce of all events
//
// Why per-site (not central): data sovereignty. Investor PII never leaves
// the host VM. Admin only proxies management ops over the SSH tunnel.

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig } from '../config';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LEN = 254;

interface InvestorEvent {
  type: 'add' | 'remove';
  email: string;
  ts: string;
}

function listFile(slug: string): string {
  const cfg = loadConfig();
  return path.join(cfg.sitesDir, slug, 'investors', 'list.jsonl');
}

export async function addInvestor(slug: string, emailRaw: string): Promise<{ added: boolean; email: string }> {
  if (!SLUG_RE.test(slug)) throw new Error('invalid_slug');
  const email = (emailRaw || '').trim().toLowerCase();
  if (!email || email.length > MAX_EMAIL_LEN || !EMAIL_RE.test(email)) throw new Error('invalid_email');
  const current = new Set(await listInvestors(slug));
  if (current.has(email)) return { added: false, email };
  const ev: InvestorEvent = { type: 'add', email, ts: new Date().toISOString() };
  const file = listFile(slug);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.appendFile(file, JSON.stringify(ev) + '\n', { mode: 0o640 });
  return { added: true, email };
}

export async function removeInvestor(slug: string, emailRaw: string): Promise<{ removed: boolean; email: string }> {
  if (!SLUG_RE.test(slug)) throw new Error('invalid_slug');
  const email = (emailRaw || '').trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) throw new Error('invalid_email');
  const current = new Set(await listInvestors(slug));
  if (!current.has(email)) return { removed: false, email };
  const ev: InvestorEvent = { type: 'remove', email, ts: new Date().toISOString() };
  const file = listFile(slug);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.appendFile(file, JSON.stringify(ev) + '\n', { mode: 0o640 });
  return { removed: true, email };
}

export async function listInvestors(slug: string): Promise<string[]> {
  if (!SLUG_RE.test(slug)) throw new Error('invalid_slug');
  const file = listFile(slug);
  if (!fs.existsSync(file)) return [];
  const raw = await fsp.readFile(file, 'utf8');
  const set = new Set<string>();
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    let ev: InvestorEvent;
    try { ev = JSON.parse(t) as InvestorEvent; } catch { continue; }
    const email = (ev.email || '').toLowerCase();
    if (!EMAIL_RE.test(email)) continue;
    if (ev.type === 'add') set.add(email);
    else if (ev.type === 'remove') set.delete(email);
  }
  return Array.from(set).sort();
}

export async function isInvestor(slug: string, email: string): Promise<boolean> {
  const list = await listInvestors(slug);
  return list.includes((email || '').toLowerCase());
}
