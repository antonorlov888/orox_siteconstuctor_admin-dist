# SPV constructor — security invariants

Single source of truth for the constructor's security posture. Each invariant
names the code path(s) that enforce it. Changes that weaken any of these must
land in the same PR that updates this document.

> **Scope note (read first).** WECO is **distributable software the customer
> self-hosts**, not a SaaS. Most TPRM checklist items that apply to
> *deployments* (DDoS protection, 24×7 NOC, customer-facing status page,
> full-disk encryption, cyber-insurance, deployment pen-test) are the
> **customer's** responsibility — not the vendor's. This document covers
> the **vendor-side** controls (product engineering, release pipeline,
> built-in security primitives). For the deployment-side checklist see
> `docs/customer-hardening.md`. For the full ownership matrix see
> `docs/SHARED_RESPONSIBILITY.md`.

## I-1 — Admin-initiated-only

**Statement.** The admin VM initiates every outbound TCP connection it needs.
Host VMs never reach back to the admin: no queue, no webhook, no scheduled
poll.

**Enforcement.**
- `admin/src/lib/tunnel.ts` dials the host's SSH endpoint and forwards
  `127.0.0.1:3001` into the admin's local loopback. The host-api binds
  `127.0.0.1:3001` — no public listener on the host exists for that port.
- `vms/host-api/src/index.ts` fastify listener only binds `HOST_API_BIND`
  from `/etc/ff-host/env`, which is hard-coded to `127.0.0.1` by
  `vms/bootstrap.sh:step_env`.
- `vms/fail2ban/jail.d/ff-host.conf` + `vms/bootstrap.sh:step_ufw` provide
  belt-and-suspenders at the firewall layer: UFW default-deny incoming with
  only 22/80/443 allowed.

## I-2 — Per-host bearer + AAD binding

**Statement.** Each host's API token is unique to that host; decrypting it
requires presenting the host's row id as Additional Authenticated Data. A
compromised host cannot forge another host's bearer.

**Enforcement.**
- `admin/src/lib/crypto.ts` encrypt/decrypt functions require an AAD
  argument; AES-GCM verifies it on decrypt. Tampering with the AAD aborts.
- `admin/src/lib/host-client.ts` + `admin/src/lib/provisioner.ts` pass
  `host.id` as the AAD when decrypting `HostVM.encrypted_api_token` and
  `HostVM.encrypted_credentials`.
- `admin/scripts/check-aad-binding.ts` scans `admin/src/` on CI (see
  `.github/workflows/security-invariants.yml`) and fails the build when any
  `encrypt(` / `decrypt(` call omits AAD or binds to a literal.

## I-3 — host-api loopback-only

**Statement.** The host-api service accepts requests only over the admin's
SSH tunnel. It never listens on a public interface.

**Enforcement.**
- `vms/host-api/src/index.ts` fastify `.listen({ host: '127.0.0.1', port: 3001 })`.
- `vms/nginx/site.conf.template` only reverse-proxies `/pdf-stream` to the
  loopback upstream. Public site URLs never expose host-api control routes.
- `vms/bootstrap.sh:step_ufw` denies 3001 at the firewall as a safety net.

## I-4 — PDF no-download

**Statement.** Uploaded PDFs are viewable inline only. The host never serves
an unprotected PDF file path; every byte passes through a short-lived signed
stream token bound to `{slug, documentId, sessionId}`.

**Enforcement.**
- `vms/host-api/src/routes/pdf-stream.ts` verifies the HS256 token (60s TTL,
  single-use in-memory nonce) and the Referer against the site's
  `server_name` list.
- Response headers: `Content-Disposition: inline`, `Cache-Control:
  private, no-store, max-age=0`, `X-Content-Type-Options: nosniff`.
- `vms/nginx/site.conf.template` on `/pdf-stream` sets `proxy_no_cache 1;
  proxy_cache_bypass 1;` + `limit_req zone=ff_pub burst=10 nodelay;`.
- Magic-bytes + `Content-Type: application/pdf` dual-check on upload,
  enforced by `vms/host-api/src/routes/documents.ts`. No override flag.

## I-5 — AAD binding on every user-scoped encryption (Stage 2)

**Statement.** Every `crypto.encrypt()` / `crypto.decrypt()` call that acts on
per-user state (login history, 2FA seeds, credentials) MUST pass a non-empty
AAD bound to the owner of that state. Generic "global" AAD is only permitted
for fleet-wide config and must be annotated with an `aad:'global'` comment.

**Why it exists.** Without AAD binding a row pasted into another user/host's
seat decrypts cleanly; the only thing between an attacker with DB read access
and someone else's secret is the master key, which is already assumed leaked
in half our threat models. AAD raises the bar.

**Enforcement.**
- `admin/prisma/schema.prisma` — `LoginEvent`, `TwoFactorSetting`,
  `TwoFactorChallenge`, and `HostVM.encrypted_*` all document their AAD in a
  column comment.
- `admin/scripts/check-aad-binding.ts` walks `admin/src/` for every
  `encrypt(` / `decrypt(` call site. It fails CI when AAD is:
    1. missing (single-argument call),
    2. an empty string / null literal, or
    3. a non-identifier WITHOUT a neighboring `aad:'global'` comment.
- `.github/workflows/security-invariants.yml` runs the lint on pushes to
  `monorepo` and on every PR.

## I-6 — Tamper-evident audit log (HMAC chain)

**Statement.** Every `AuditEvent` row is HMAC-chained to its predecessor.
Mutating, deleting, or back-dating any row breaks every row after it and
the verifier reports the first break. The same property holds for the
host-api JSONL audit log.

**Why it exists.** A reviewer's first question is "what stops a DBA with
DATABASE_URL from rewriting audit history?" Without a chain, nothing
does — `DELETE FROM "AuditEvent" WHERE actor_user_id='boris'` leaves no
trace. The HMAC chain detects every mutation; the off-system SIEM
forward (FF_AUDIT_SIEM_URL) catches the rarer case of forged appends.

**Enforcement.**
- `admin/src/lib/audit.ts` — every write computes
  `mac = HMAC(FF_AUDIT_SECRET, prev_mac || '|' || line_canonical)`.
  `line_canonical` is a v0.0.31 column storing the exact bytes that
  were HMAC'd (Postgres JSONB does not preserve key order, so the bytes
  must be persisted alongside the row).
- `admin/src/lib/audit-verify.ts` + `admin/scripts/audit-verify.ts` —
  walks the chain in `chain_seq` order, recomputes every MAC, reports
  the first failure.  Run as `npm run audit:verify`.
- `vms/host-api/src/lib/audit.ts` — same scheme for the per-host JSONL
  log; secret read from `/etc/ff-host/audit_secret` (0400, root-owned).
- Real-time off-system witness: `FF_AUDIT_SIEM_URL` (Splunk HEC /
  Elastic / customer SIEM). Required by reviewer's TPRM checklist.
- `chattr +a` is set on `/var/log/ff-host-audit.jsonl` by
  `vms/bootstrap.sh` so even root cannot rewrite past lines without
  first removing the immutable+append flag.

**Defense against re-anchoring (v0.0.32, I-7).** Every row also carries
an Ed25519 signature over `chain_seq||prev_mac||mac` produced by a
witness key whose private half lives separately from `FF_AUDIT_SECRET`
(KMS / HSM / offline USB; loaded via `FF_AUDIT_WITNESS_KEY`). A leak of
`FF_AUDIT_SECRET` alone is no longer enough to forge history because
the verifier — when given the witness public key via
`audit-verify --witness-pub …` — also rejects rows whose signature
fails. Sealed-mode operators set `FF_AUDIT_WITNESS_REQUIRED=1` so the
admin refuses to write unsigned rows.

## I-7 — Audit chain witness (Ed25519, separate custody)

**Statement.** Every `AuditEvent` row written under v0.0.32+ carries an
Ed25519 signature whose private key lives in a custody domain disjoint
from `FF_AUDIT_SECRET`. Forging history requires both keys.

**Why it exists.** I-6 alone has a single-secret weakness: a leak of
`FF_AUDIT_SECRET` plus `DATABASE_URL` is enough to rewrite the chain.
I-7 splits the trust: the HMAC chain answers "was every row written by
this admin process?" and the witness signature answers "was every row
acknowledged by an independent custody domain?" Banks running
sealed-mode require both.

**Enforcement.**
- `admin/src/lib/audit-witness.ts` loads the private key from
  `FF_AUDIT_WITNESS_KEY` (file:/path or env:VAR; KMS providers in
  v0.0.33). Refuses non-Ed25519 keys.
- `admin/src/lib/audit.ts` calls `signWitness(seq, prev_mac, mac)` on
  every write. With `FF_AUDIT_WITNESS_REQUIRED=1`, an unavailable key
  causes the write to be refused.
- `admin/src/lib/audit-verify.ts` (`audit-verify --witness-pub PATH`)
  rejects rows whose signature fails Ed25519 verify against the
  supplied public key. `--require-witness` fails if any row is unsigned.
- `admin/scripts/generate-audit-witness-key.ts` creates a fresh keypair
  and prints the operator runbook.
- `admin/tests/audit-witness.test.ts` locks the round-trip + tamper
  semantics (7 cases).

## I-8 — Sealed-mode MFA enforcement

**Statement.** With `FF_SEALED_MODE=1`, no privileged user
(`admin`/`superadmin`) can complete password-step authentication
without an enabled 2FA setting. `operator`-role users are unaffected
(they cannot perform destructive actions without an explicit grant —
see `lib/grants.ts`).

**Why it exists.** `FF_REQUIRE_2FA` only triggers 2FA *for users who
chose to enroll*. The auditor's NIST 800-63B AAL2 reading requires
that 2FA be MANDATORY for accounts that can write fleet state. Sealed
mode + `FF_TOTP_ONLY=1` together produce phishing-resistant AAL2 with
no opt-out path.

**Enforcement.**
- `admin/src/lib/twofa.ts:sealedModeDecision()` returns `'allow' |
  'enroll' | 'deny'` based on user role + enrollment + grace window.
- `admin/src/app/api/auth/password-step/route.ts` returns 403
  `mfa_enrollment_required` on `'deny'`.
- `FF_SEALED_MODE_GRACE_DAYS=N` allows new privileged users to enroll
  on first login during a configurable window.

## I-9 — Admin-side rich-text sanitization (defense in depth)

**Statement.** The admin's `RichTextEditor` sanitizes every HTML
fragment that touches the DOM, in addition to the renderer's emit-time
sanitize. A poisoned DB row cannot pwn an operator viewing the editor.

**Enforcement.**
- `admin/src/components/BlockEditor/RichTextEditor.tsx` passes both
  incoming `value` (DB → DOM) and outgoing `onChange` (DOM → DB)
  through `isomorphic-dompurify` with a hard tag/attr allowlist.
- `vms/renderer/src/blocks/sanitize.ts` remains the authoritative gate
  on the public-facing emit path.
- `admin/next.config.mjs` ships a baseline CSP with
  `frame-ancestors 'none'`, `object-src 'none'`,
  `upgrade-insecure-requests`, and HSTS / X-Frame-Options /
  Cross-Origin-* / Permissions-Policy headers.



## Already shipped — common reviewer "missing" findings

These items appear on TPRM rejection lists; they are SHIPPED, not
out-of-scope. Pointers below for verification:

- **Multi-user RBAC + per-site grants**: shipped v0.0.21 (P1.11).
  `prisma.UserHostGrant`, `prisma.UserSiteGrant`, `lib/grants.ts` +
  `lib/grant-guard.ts` enforce `requireSiteAccess()` /
  `requireHostAccess()` at every write route. Operator-role users
  cannot act on a host without an explicit grant.
- **Master-secret HSM/KMS/Vault custody**: shipped v0.0.23+.
  `lib/master-secret.ts` supports five providers — `file:`, `env-cmd:`
  (e.g. shells out to AWS CLI), `vault:` (HashiCorp Vault), `aws-kms:`,
  `gcp-kms:`. `MASTER_SECRET=file:/etc/ff-admin/master.key` is the
  default; banks set `MASTER_SECRET=aws-kms:arn:aws:kms:…`.
- **Phishing-resistant MFA enforcement**: shipped v0.0.32 (I-8) +
  v0.0.30 (`FF_TOTP_ONLY=1`). With `FF_SEALED_MODE=1` +
  `FF_TOTP_ONLY=1`, every privileged login is RFC 6238 TOTP (NIST
  800-63B AAL2). No email-OTP, no opt-out.
- **WCAG 2.2 AA accessibility statement**: shipped at
  `weco.nexaxt.com/pages/accessibility.html` covering EU EAA, ADA
  Title III, EN 301 549 §9, UK Equality Act, KZ disability-access law.
- **Tamper-evident audit + dual-custody witness**: I-6 + I-7 above.
- **Signed releases + SBOM**: every tag in
  `antonorlov888/orox_siteconstuctor_admin-dist` ships a CycloneDX
  SBOM, an SHA-256 manifest, and a minisign signature. Public key is
  baked into `install.sh`; the installer self-checks itself before
  doing anything.
- **Append-only host audit log**: `chattr +a` on
  `/var/log/ff-host-audit.jsonl` (set by `vms/bootstrap.sh`).

## Out of scope for Phase 1 / Stage 2

- Volumetric L3/L4 DDoS — hosting provider's problem. Cloudflare is a
  documented deployment option (see `docs/deployment-cloudflare.md`).
- Full-disk encryption is REQUIRED but not enforced by `install.sh`.
  Operators must set up LUKS at VM provisioning (or use a provider
  with encrypted-at-rest storage — Hetzner, AWS, GCP all default to
  encrypted volumes). `install.sh` checks `/proc/cmdline` for
  `cryptdevice=` on bare-metal installs and warns if absent.
- SOC 2 / ISO 27001 audit — vendor is currently in Stage 0 of the
  ISO 27001 readiness program. Estimated certification: 2027-Q1.
- Customer-IdP federation (SAML / OIDC / SCIM) — on the v0.0.40
  roadmap. Banks that need it before then can use the `User.email`
  + `User.role` model with externally-provisioned passwords (rotate
  via `scripts/add-admin.ts`).
