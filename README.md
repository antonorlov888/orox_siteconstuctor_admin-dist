# WECO — SPV Compliance Website Constructor (monorepo)

> **Note on naming:** the canonical product name is **WECO** (sales site `weco.nexaxt.com`, npm package `weco-admin`). The legacy GitHub repo path `ff_webpage_constuctor_admin` and dist repo `orox_siteconstuctor_admin-dist` carry a typo (`constuctor` instead of `constructor`); they are kept for URL stability — release downloads, customer install scripts, and audit snapshots all reference these paths. Repo rename is on the 2027 roadmap and would require a coordinated dist-URL migration with active customers.

> **Vendor scope (read first if you're a TPRM reviewer).** WECO is
> **distributable software the customer self-hosts** — not a SaaS. The
> vendor (NexaXT) does not run customer infrastructure, has no production
> environment to attach an SLA to, and has no customer data in flight.
> Most TPRM checklist items belong to the customer's deployment, not the
> vendor's product. See [`docs/SHARED_RESPONSIBILITY.md`](docs/SHARED_RESPONSIBILITY.md)
> for the ownership matrix and [`docs/customer-hardening.md`](docs/customer-hardening.md)
> for the deployment-side checklist.

A two-target project for provisioning and operating a fleet of SPV landing-page
host VMs:

- **admin/** — Next.js control plane. Owns users, host registry, domain map,
  deploy log, nightly backups. Talks to each host over an SSH local
  port-forward. Phase 1 runs on a single Ubuntu VM.
- **vms/** — host-VM runtime. `bootstrap.sh` provisions a fresh Ubuntu host,
  then installs the Fastify host-api service + renderer CLI + nginx site
  templates + certbot.
- **shared/** — the canonical block schema (`shared/blocks.ts`). Imported by
  both admin and vms; there is exactly one copy.

Each site's content lives on the host VM only. Admin stores zero site content.

## Deploy targets

| Role        | Machine        | Entry point                           | Port |
| ----------- | -------------- | ------------------------------------- | ---- |
| Admin       | one Ubuntu VM  | `admin/install.sh`                    | 80   |
| Host (×N)   | per-site Ubuntu| `vms/bootstrap.sh` (via admin)        | 3001 (local-only)|

The admin installer clones this monorepo to `/opt/ff-admin` and runs the app
from `/opt/ff-admin/admin/`. The host installer clones it to
`/opt/ff-host-src` and runs the service from `/opt/ff-host-src/vms/host-api/`.

## Admin one-shot install

The repo is private for now, so the installer needs a GitHub personal access
token with `repo:read` scope. Export it as `GH_TOKEN` and pass `-E` to sudo so
the variable survives the privilege drop:

```
GH_TOKEN=<your-pat> \
  curl -fsSL https://raw.githubusercontent.com/antonorlov888/ff_webpage_constuctor_admin/v0.1.0/admin/install.sh \
  | sudo -E bash
```

### HTTPS (recommended)

Pass `--domain <fqdn>` to the installer (point the FQDN's A record at the VM
first) and it will run `certbot --nginx -d <fqdn>` to provision a Let's Encrypt
cert and write an HTTPS-with-HSTS server block. Without `--domain`, the
installer serves HTTP on port 80 with a loud warning in the summary.

```
GH_TOKEN=<pat> \
  curl -fsSL https://raw.githubusercontent.com/.../admin/install.sh \
  | sudo -E bash -s -- --domain admin.example.com
```

Re-running is safe — every step is idempotent.

## Release process (F-09)

`install.sh` embeds a baked-in SHA-256 of its own contents. A release branch /
tag must bake in the real hex before the installer will accept itself:

1. Tag the repo: `git tag vX.Y.Z && git push --tags`.
2. Compute `sha256sum admin/install.sh` on that commit.
3. Replace the literal `PLACEHOLDER_REPLACE_AT_RELEASE` in the tag's
   `admin/install.sh` with that hex (this may involve amending the tag commit
   or tagging a subsequent commit).
4. README's `curl` snippet MUST pin the matching `vX.Y.Z` tag.

The installer refuses to run with the placeholder SHA unless the operator
explicitly sets `FF_ALLOW_UNVERIFIED=1` (intended for local dev only).

## Backups (F-07)

Nightly `pg_dump` + `tar` of host content lands in `/var/backups/spv/` owned by
`ffadmin:ffadmin` with directory mode `0700` and file mode `0600`.

**Back `MASTER_SECRET` up SEPARATELY from the pg_dump.** The admin DB stores
per-host SSH keys encrypted with `MASTER_SECRET` (AES-256-GCM). A restore from
`pg_dump` alone is useless without the key — and a backup of both together
re-creates the single-point-of-failure we encrypted against. Store
`MASTER_SECRET` in your password manager / vault / HSM, never alongside the DB
dump.

## Site theming (schema v2)

Every site carries a `theme` object on its `SiteConfig` that the renderer
turns into CSS custom properties (`--color-primary`, `--font-heading`, …) on
the rendered page. Schema is bumped to `v2` (`SUPPORTED_SCHEMA_VERSIONS =
[1, 2]`) — older v1 configs still render and are back-filled with the
"Classic Corporate" preset on read.

**Presets** (see `shared/theme-presets.ts`):

- **Classic Corporate** — blue primary, gold accent, serif headings / sans body, subtle radius.
- **Modern Minimal** — near-black primary, blue accent, all-Inter, rounded, narrow container.
- **Legal Document** — stone palette, all-Merriweather serif, zero radius, narrow container.
- **Financial Gold** — navy + gold, Playfair Display headings, Lato body, subtle radius.
- **Dark Professional** — dark canvas, light blue primary, Space Grotesk + Inter, rounded, wide.

Presets are editable — use the admin's "Design" tab on a site (next to
"Content") to pick a preset or tweak colours, fonts, heading style, radius,
and container width. A sandboxed iframe preview loads the real Google Fonts
so you can see final look before deploying.

Offline eyeball tool: `cd vms/renderer && node dist/preview-cli.js` writes
one sample HTML per preset to `/tmp/ff-preview-<slug>.html`.

## Operations

All commands assume SSH as a sudoer on the admin VM with the monorepo at
`/opt/ff-admin/` (the default install layout).

### Add a second admin user

```
sudo -u ffadmin bash -lc '
  cd /opt/ff-admin/admin && set -a; . ./.env; set +a; \
  node scripts/dist/scripts/add-admin.js ops@firm.local
'
```
The helper prints `{"email":"...","password":"...","created":true}` on new
accounts. Copy the password immediately — it is not stored or printable again.
Re-running with an existing email rotates the password instead.

### Rotate a host's bearer token

```
# On the host VM:
sudo rm -f /etc/ff-host/bearer

# On the admin VM:
sudo -u postgres psql ff_admin -c "
  UPDATE \"HostVM\" SET encrypted_api_token=NULL, api_token_hash=NULL
  WHERE ip='<host-ip>';
"
```
Then click **Resume bootstrap** on the host's detail page. Admin generates a
fresh 32-byte bearer, drops it on the host, and re-runs bootstrap (which
writes `/etc/ff-host/bearer` fresh).

### Apply database migrations after a code update

```
sudo -u ffadmin bash -lc '
  cd /opt/ff-admin/admin && set -a; . ./.env; set +a; \
  node_modules/.bin/prisma migrate deploy
'
```
Re-run `update-admin.sh --no-pull` afterwards so the running Next server
picks up any new Prisma client code.

### Roll back a site deploy (host-side manual)

Each successful deploy renames the previous render to `<slug>.prev/`. To swap
back:

```
# On the host VM:
cd /var/www
sudo mv <slug> <slug>.failed
sudo mv <slug>.prev <slug>
sudo systemctl reload nginx
```
Phase 2 will expose this as a UI button on the site detail page.

### Debug a failed bootstrap

The host writes one JSON line per step to `/var/log/ff-bootstrap.json`:

```
ssh root@<host-ip> 'cat /var/log/ff-bootstrap.json'
```
Fields are `{ts, step, status, detail}`. `status: failed` identifies the
broken step. Common failures and fixes:

- **bearer**: admin didn't pass `API_TOKEN`. Click **Resume** from admin UI.
- **apt_install / nodejs**: host has no internet access to the package repos.
  Use the offline install bundle (see Sprint B docs) or whitelist the repo
  endpoints on the firm firewall.
- **build**: look at `ssh root@<ip> 'journalctl -u ff-host-api -n 100'` for
  the typescript error. Usually a stale `node_modules` — the host's
  `Resume` path wipes and rebuilds.

To re-run bootstrap directly on a host (bypassing admin):

```
ssh root@<host-ip> 'sudo API_TOKEN=<existing-bearer> bash /opt/ff-host-src/vms/bootstrap.sh'
```

## Where to go next

- `admin/README.md` (if present) — admin-side operator notes.
- `vms/README.md` — host-runtime operator notes.
- `admin/.env.example` — every env var the admin app reads.
- `admin/install.sh` — authoritative admin install sequence.
- `vms/bootstrap.sh` — authoritative host bootstrap sequence.
