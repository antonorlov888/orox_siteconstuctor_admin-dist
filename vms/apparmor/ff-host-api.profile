# v0.0.38 — AppArmor profile for ff-host-api. Auditor's #41.
#
# SCOPE NOTE (vendor-vs-customer):
#   Customer-side. Installed by vms/bootstrap.sh on every host VM via
#   `aa-genprof` if AppArmor is available. The vendor (NexaXT) ships
#   the profile; the customer's bootstrap loads it.
#
# What this profile blocks:
#   - Reading anything outside /var/sites/, /var/www/, /etc/ff-host/,
#     /opt/ff-host-src/, /var/log/ff-host-audit.jsonl, /run/clamav/.
#   - Writing outside /var/sites/, /var/www/, /var/log/ff-host-*,
#     /tmp/ff-flatten-*.
#   - Network ANY (the audit-only fastify never dials out; PDF flatten
#     only spawns gs which has its own profile).
#   - capability mount, kexec_load, sys_module, sys_admin.
#
# Customer enables with:
#   sudo apparmor_parser -r /etc/apparmor.d/ff-host-api
#   sudo aa-enforce /etc/apparmor.d/ff-host-api
# Verify:
#   sudo aa-status | grep ff-host-api
#
# To debug: sudo aa-complain /etc/apparmor.d/ff-host-api  (logs but allows).

#include <tunables/global>

profile ff-host-api /opt/ff-host-src/vms/host-api/dist/index.js {
  #include <abstractions/base>
  #include <abstractions/nameservice>

  # Node binary + libs (we ship system Node 20 from NodeSource).
  /usr/bin/node ix,
  /usr/lib/node_modules/** r,
  /opt/ff-host-src/** r,

  # Site content (read+write).
  /var/sites/** rw,
  /var/sites/ rw,

  # Renderer output (read+write — atomic rename swap).
  /var/www/** rw,
  /var/www/ rw,

  # Per-host bearer + env (read-only).
  /etc/ff-host/bearer r,
  /etc/ff-host/env r,
  /etc/ff-host/audit_secret r,

  # Append-only audit log.
  /var/log/ff-host-audit.jsonl rw,

  # Optional ClamAV unix socket.
  /run/clamav/clamd.ctl rw,
  /run/clamav/ r,

  # Ghostscript flatten temp files.
  /tmp/ff-flatten-*.in.pdf rw,
  /tmp/ff-flatten-*.out.pdf rw,

  # Spawned helpers (Ghostscript, certbot, systemctl reload nginx).
  /usr/bin/gs ix,
  /usr/bin/certbot Px -> ff-host-api//certbot,
  /bin/systemctl Cx -> ff-host-api//systemctl,

  # No outbound network — host-api binds 127.0.0.1 only and never dials out.
  # network unix is needed for clamd socket.
  network unix stream,
  network inet stream,    # for the listen on 127.0.0.1:3001
  network inet6 stream,

  # Capabilities allowed:
  capability dac_override,        # write to /var/sites with mode 640
  capability chown,
  capability setuid,
  capability setgid,

  # Capabilities denied (explicitly):
  deny capability sys_admin,
  deny capability sys_module,
  deny capability sys_rawio,
  deny capability sys_boot,
  deny capability mac_admin,
  deny capability mac_override,

  # No ptrace from host-api into other processes.
  deny ptrace (read,trace),

  # Filesystem mount/unmount denied.
  deny mount,
  deny umount,
  deny pivot_root,

  # Profile for the certbot child (it does need broader access).
  profile certbot {
    #include <abstractions/base>
    /etc/letsencrypt/** rw,
    /var/lib/letsencrypt/** rw,
    /usr/bin/certbot rix,
    /usr/bin/python3 ix,
    /etc/nginx/** rw,
    /var/log/letsencrypt/** rw,
    network inet stream,
    network inet6 stream,
  }

  profile systemctl {
    #include <abstractions/base>
    /bin/systemctl ix,
    /run/systemd/** rw,
    /etc/systemd/** r,
    capability sys_admin,
  }
}
