# Install — SPV Site Constructor Admin (v0.0.64)

This is the operator's walkthrough for a fresh **admin VM** install. Host-VM
provisioning is performed by the admin UI itself (it ships `vms/bootstrap.sh`
to each host over SSH); you do not need to run anything on the host VMs by
hand.

> The vendor does not run customer infrastructure. You install, operate, and
> back up the admin VM and host VMs yourself, inside your own network.
> Continued use of this software past the 7-day trial period requires a
> commercial licence — see `LICENSE`.

## Prerequisites

1. **Admin VM** — Ubuntu 22.04 or 24.04 LTS, 2 vCPU, 4 GB RAM, 20 GB disk,
   public IPv4. Outbound HTTPS (443) to GitHub, Let's Encrypt, and your
   chosen package mirrors. Inbound 22 (your bastion only), 80, 443.
2. **DNS** — an A record pointing your admin FQDN (for example
   `admin.example.com`) at the admin VM's public IP. The installer needs
   this resolved before it requests a TLS certificate.
3. **GitHub PAT** — a personal access token with `repo:read` scope, exported
   as `GH_TOKEN` so the installer can clone this private dist repo. Pass
   `-E` to `sudo` so the variable survives the privilege drop.
4. **MASTER_SECRET** — generate a 32-byte master key once, before install:

       openssl rand -hex 32

   Store this value in a vault. It encrypts every per-host SSH credential
   in the admin database. Losing it means you cannot decrypt any host
   record. Backing it up alongside the database defeats the encryption.

## One-shot install

Run on a fresh admin VM as a sudoer:

```bash
GH_TOKEN=<your-pat> \
  curl -fsSL https://raw.githubusercontent.com/antonorlov888/orox_siteconstuctor_admin-dist/v0.0.64/admin/install.sh \
  | sudo -E bash -s -- --domain admin.example.com
```

The installer:

1. Creates the `ffadmin` system user and `/opt/ff-admin/`.
2. Installs Node.js, Postgres, nginx, certbot.
3. Clones `v0.0.64` of this repo into `/opt/ff-admin/`.
4. Generates `/opt/ff-admin/admin/.env` from defaults — you will edit it
   in the next step.
5. Runs `prisma migrate deploy` and `npm run seed:admin`.
6. Provisions a Let's Encrypt cert for `--domain` and writes an HTTPS
   server block with HSTS.
7. Enables and starts the `ff-admin` systemd unit.

Re-running is safe. Every step is idempotent.

### Self-check on the installer

`install.sh` embeds the SHA-256 of its own contents and refuses to run if
the embedded digest does not match the file on disk. This guards against
in-flight tampering of the install URL. To bypass for local-only
development, set `FF_ALLOW_UNVERIFIED=1` — never set this on a production
admin VM.

## Post-install configuration

Edit `/opt/ff-admin/admin/.env`:

| Var               | Required | Notes                                                                 |
| ----------------- | -------- | --------------------------------------------------------------------- |
| `DATABASE_URL`    | yes      | Postgres connection string. Local socket by default.                  |
| `NEXTAUTH_SECRET` | yes      | 32-byte random; `openssl rand -hex 32`. Different from MASTER_SECRET. |
| `NEXTAUTH_URL`    | yes      | `https://admin.example.com`.                                          |
| `MASTER_SECRET`   | yes      | The 32-byte hex you generated in step 4 of Prerequisites.             |
| `MASTER_KEY_VERSION` | yes   | `1` for fresh installs.                                               |
| `ADMIN_EMAIL`     | yes      | First admin user. The seed script prints the initial password.        |
| `BACKUP_DIR`      | no       | Defaults to `/var/backups/spv`.                                       |

Then restart:

```bash
sudo systemctl restart ff-admin
sudo systemctl status  ff-admin
```

## First admin login

Browse to `https://admin.example.com` and sign in with `ADMIN_EMAIL` and the
password printed by the seed script. The seed script writes the password to
stdout exactly once — store it in your password manager immediately, it is
not recoverable from the database.

## Add a second admin user

```bash
sudo -u ffadmin bash -lc '
  cd /opt/ff-admin/admin && set -a; . ./.env; set +a; \
  node scripts/dist/scripts/add-admin.js ops@firm.local
'
```

The helper prints `{"email":"...","password":"...","created":true}` for new
accounts. Re-running with an existing email rotates the password.

## Bring up your first host VM

In the admin UI:

1. Go to **Hosts → Add host**.
2. Fill in the host VM's IP, SSH user, and paste its private SSH key. The
   key is encrypted at rest in the admin DB before it lands on disk.
3. Click **Bootstrap**. The admin uploads itself to `/opt/ff-host-src/`,
   generates a 32-byte bearer token, and runs `vms/bootstrap.sh` over SSH.
4. Watch the bootstrap log stream. On `status: ok`, the admin smoke-tests
   `/capabilities` through an SSH tunnel and the host appears as
   **healthy**.

## Backups

A `pg_dump` + tar of host content runs nightly at 02:30 local time and
lands in `/var/backups/spv/` (mode `0700`, owned by `ffadmin`). Mirror that
directory off the admin VM with the tool of your choice (`restic`, `rclone`,
`borgmatic`). Mirror `MASTER_SECRET` to a **separate** location — never to
the same backup target as the database dump.

## Updating to a new release

```bash
sudo bash /opt/ff-admin/admin/scripts/update-admin.sh v0.0.65
```

`update-admin.sh` pulls the requested tag, runs `prisma migrate deploy`,
rebuilds, and reloads the systemd unit. Add `--no-pull` if you uploaded the
new tarball by hand and the VM has no GitHub credentials.

## Uninstall

```bash
sudo systemctl disable --now ff-admin
sudo certbot delete --cert-name admin.example.com
sudo rm -rf /opt/ff-admin
sudo userdel -r ffadmin
sudo -u postgres dropdb ff_admin
sudo -u postgres dropuser ffadmin
```

If your trial period has expired you must complete the uninstall within
24 hours and destroy all backups taken during the trial — see `LICENSE`,
section 2.

## Getting help

If a step fails, check:

- `journalctl -u ff-admin -n 200` — admin server logs.
- `/var/log/ff-bootstrap.json` on a target host — host bootstrap steps.
- `SECURITY.md` — invariants you cannot disable, even with a config flag.

For commercial-licence enquiries or trial extensions, contact the vendor.
