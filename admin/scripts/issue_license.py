#!/usr/bin/env python3
# ruff: noqa
"""
Issue a commercial license JWT for a customer.

Three ways to run:

  1. Interactive (run with no args) — the script prompts for each field with
     an explanation. Best when you don't remember what each value means.

         ./scripts/issue_license.py

  2. A preset + override (fastest for a typical deal):

         ./scripts/issue_license.py --preset standard \\
             --customer-id acme-capital \\
             --customer-name "Acme Capital LP" \\
             --expires 2027-04-24

  3. Fully explicit:

         ./scripts/issue_license.py \\
             --customer-id      acme-capital \\
             --customer-name    "Acme Capital LP" \\
             --max-hosts        5 \\
             --max-admin-users  3 \\
             --tier             standard \\
             --features         rbac,audit-export,custom-branding \\
             --expires          2027-04-24

Output:
  - The signed JWT is written to ~/.orox/licenses/<customer-id>.jwt (mode 0400).
    Pass --stdout to emit it to stdout instead (legacy scripts).
  - A human-readable summary of entitlements is printed to stderr.

The signing key is read from $FF_LICENSE_PRIVATE_KEY_FILE or, by default,
~/.orox/license-signing.key. It NEVER leaves your laptop.

Adding a new feature flag: extend KNOWN_FEATURES below *and* the matching
set in admin/src/lib/license.ts + admin/scripts/issue-license.ts. Unknown
flags are rejected here so a typo doesn't ship to a customer.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives.serialization import load_pem_private_key
except ImportError:
    sys.stderr.write(
        "missing dependency: cryptography\n"
        "  install it with:  /usr/bin/python3 -m pip install --user cryptography\n"
    )
    sys.exit(2)


# Must stay in sync with admin/scripts/issue-license.ts and admin/src/lib/license.ts.
ISSUER = "orox-admin-licensor"
AUDIENCE = "orox-admin"
MIN_SECRET_LEN = 32  # Ed25519 private key is 32 bytes raw; PEM wrapper adds some.
KNOWN_FEATURES = {
    "rbac",
    "audit-export",
    "custom-branding",
    "sso-saml",
    "air-gap-install",
}
TIERS = ("none", "standard", "premium")

# Pre-canned tiers — Starter, Standard, Premium. Pick one with --preset and
# override any field afterwards. Expiry is deliberately NOT preset: you almost
# always pick it per-deal.
PRESETS = {
    "starter": {
        "max_hosts": 2,
        "max_admin_users": 2,
        "tier": "none",
        "features": "",
    },
    "standard": {
        "max_hosts": 5,
        "max_admin_users": 3,
        "tier": "standard",
        "features": "rbac,audit-export,custom-branding",
    },
    "premium": {
        "max_hosts": 10,
        "max_admin_users": 5,
        "tier": "premium",
        "features": "rbac,audit-export,custom-branding,sso-saml,air-gap-install",
    },
}


# --------------------------------------------------------------------------
# Validation
# --------------------------------------------------------------------------

CUSTOMER_ID_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _validate_customer_id(s: str) -> str:
    s = s.strip().lower()
    if not CUSTOMER_ID_RE.match(s):
        raise ValueError("customer-id must be kebab-case (a-z, 0-9, hyphens between words)")
    return s


def _validate_customer_name(s: str) -> str:
    s = s.strip()
    if not s:
        raise ValueError("customer-name cannot be empty")
    return s


def _validate_int(s: str | int, name: str) -> int:
    try:
        n = int(s)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be an integer, got: {s!r}")
    if n < 1:
        raise ValueError(f"{name} must be >= 1")
    return n


def _validate_tier(s: str) -> str:
    s = s.strip().lower()
    if s not in TIERS:
        raise ValueError(f"tier must be one of: {', '.join(TIERS)}")
    return s


def _validate_features(s: str) -> list[str]:
    if not s or not s.strip():
        return []
    parts = [p.strip() for p in s.split(",") if p.strip()]
    unknown = [p for p in parts if p not in KNOWN_FEATURES]
    if unknown:
        raise ValueError(
            f"unknown feature(s): {', '.join(unknown)}. "
            f"Known: {', '.join(sorted(KNOWN_FEATURES))}"
        )
    # Preserve order; de-dupe.
    seen, out = set(), []
    for p in parts:
        if p not in seen:
            seen.add(p)
            out.append(p)
    return out


def _validate_expires(s: str) -> datetime:
    s = s.strip()
    if not DATE_RE.match(s):
        raise ValueError("expires must be YYYY-MM-DD")
    try:
        d = datetime.fromisoformat(f"{s}T23:59:59+00:00")
    except ValueError as e:
        raise ValueError(f"expires is not a real date: {e}")
    now = datetime.now(timezone.utc)
    if d <= now:
        raise ValueError(f"expires is in the past ({d.isoformat()} <= {now.isoformat()})")
    return d


# --------------------------------------------------------------------------
# Resolved arguments
# --------------------------------------------------------------------------

@dataclass
class Args:
    customer_id: str
    customer_name: str
    max_hosts: int
    max_admin_users: int
    tier: str
    features: list[str]
    expires: datetime
    license_id: str
    key_file: Path
    out_path: Path
    to_stdout: bool


# --------------------------------------------------------------------------
# Interactive prompts
# --------------------------------------------------------------------------

def _prompt(label: str, explanation: str, default: str | None, validator) -> object:
    """Ask a question until a valid answer comes back. explanation is shown once."""
    if not sys.stdin.isatty():
        raise RuntimeError(
            f"{label}: required but no --{label.replace('_', '-')} passed and stdin is not a TTY"
        )
    # Print the explanation once.
    sys.stderr.write(f"\n  {label}\n")
    for line in explanation.strip().splitlines():
        sys.stderr.write(f"    {line.strip()}\n")
    while True:
        suffix = f" [{default}]" if default else ""
        sys.stderr.write(f"  > {label}{suffix}: ")
        sys.stderr.flush()
        raw = sys.stdin.readline()
        if not raw:
            raise KeyboardInterrupt()
        raw = raw.rstrip("\n")
        if not raw and default is not None:
            raw = default
        try:
            return validator(raw)
        except ValueError as e:
            sys.stderr.write(f"    ! {e}. try again.\n")


FIELD_HELP = {
    "customer-id": (
        "Stable short id for this customer. Lower-case kebab: letters, digits, hyphens.",
        "Example: acme-capital, meridian-spv-partners, demo-fund-ltd",
        "Goes into the JWT `sub` claim (customer:<id>).",
    ),
    "customer-name": (
        "Display name. Shows up in the admin UI's license page.",
        "Example: \"Acme Capital LP\"",
    ),
    "max-hosts": (
        "How many host VMs this customer may register. Integer >= 1.",
        "Enforced at host-create time. 5 is typical for mid-size.",
    ),
    "max-admin-users": (
        "How many admin users (logins) this customer may create. Integer >= 1.",
        "Enforced when creating new admins in the UI or via the CLI. 3 is typical.",
    ),
    "tier": (
        "Support tier. One of: none, standard, premium.",
        "Informational today — no runtime gate; affects your ops response SLA.",
    ),
    "features": (
        "Feature flags (comma-list, no spaces). Empty = no extras beyond base.",
        f"Known: {', '.join(sorted(KNOWN_FEATURES))}",
        "Typical: rbac,audit-export,custom-branding",
    ),
    "expires": (
        "Expiry date, YYYY-MM-DD. Must be in the future.",
        "14-day grace window past expiry — admin stays usable but refuses new hosts/users.",
        "Typical: 1 year from today for annual contracts.",
    ),
}


def _interactive(args: argparse.Namespace) -> Args:
    """Resolve every field from one of: CLI flag → preset → interactive prompt.

    The rules per field:
      - If --<flag> was passed, use it (validated).
      - Else if a preset supplies it, use the preset value silently.
      - Else if stdin is a TTY, prompt (with preset as default if any).
      - Else raise — can't continue unattended without a value.
    """
    preset = PRESETS.get(args.preset) if args.preset else None

    def resolve(
        flag_key: str,
        arg_attr: str,
        preset_key: str | None,
        validator,
    ):
        cli_val = getattr(args, arg_attr)
        if cli_val is not None:
            return validator(cli_val if isinstance(cli_val, str) else str(cli_val))
        preset_val = preset.get(preset_key) if preset and preset_key else None
        if preset_val is not None and not sys.stdin.isatty():
            return validator(str(preset_val))
        default = str(preset_val) if preset_val is not None else None
        return _prompt(flag_key, "\n".join(FIELD_HELP[flag_key]), default, validator)

    customer_id     = resolve("customer-id",      "customer_id",      None,             _validate_customer_id)
    customer_name   = resolve("customer-name",    "customer_name",    None,             _validate_customer_name)
    max_hosts       = resolve("max-hosts",        "max_hosts",        "max_hosts",      lambda s: _validate_int(s, "max-hosts"))
    max_admin_users = resolve("max-admin-users",  "max_admin_users",  "max_admin_users",lambda s: _validate_int(s, "max-admin-users"))
    tier            = resolve("tier",             "tier",             "tier",           _validate_tier)
    features        = resolve("features",         "features",         "features",       _validate_features)
    expires         = resolve("expires",          "expires",          None,             _validate_expires)

    license_id = args.license_id or f"LIC-{datetime.now(timezone.utc).year}-{uuid.uuid4().hex[:8]}"

    key_file = Path(args.key_file).expanduser()
    out_dir = Path(args.out_dir).expanduser()
    out_path = (
        Path("/dev/stdout") if args.to_stdout else out_dir / f"{customer_id}.jwt"
    )

    return Args(
        customer_id=customer_id,
        customer_name=customer_name,
        max_hosts=max_hosts,
        max_admin_users=max_admin_users,
        tier=tier,
        features=features,
        expires=expires,
        license_id=license_id,
        key_file=key_file,
        out_path=out_path,
        to_stdout=args.to_stdout,
    )


# --------------------------------------------------------------------------
# JWT construction
# --------------------------------------------------------------------------

def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _sign_jwt(payload: dict, key: Ed25519PrivateKey) -> str:
    header = {"alg": "EdDSA", "typ": "JWT"}
    # sort_keys=True for deterministic hashing (helps test reproducibility);
    # separators=(",", ":") matches jose's compact encoding.
    header_b64 = _b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    sig = key.sign(signing_input)
    return f"{header_b64}.{payload_b64}.{_b64url(sig)}"


def _build_payload(a: Args) -> dict:
    now = int(datetime.now(timezone.utc).timestamp())
    return {
        "license_id": a.license_id,
        "customer_name": a.customer_name,
        "max_hosts": a.max_hosts,
        "max_admin_users": a.max_admin_users,
        "features": a.features,
        "support_tier": a.tier,
        "iss": ISSUER,
        "aud": AUDIENCE,
        "sub": f"customer:{a.customer_id}",
        "iat": now,
        "exp": int(a.expires.timestamp()),
    }


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------

def _parse_cli(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Issue a commercial license JWT. Named args — no positional order to memorise.",
        epilog=(
            "Run with no args to enter interactive mode (prompts for each field with explanation).\n"
            "Use --preset starter|standard|premium to fill the numeric fields; still asks for\n"
            "customer-id, customer-name, and expires.\n"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    p.add_argument("--customer-id", help="kebab-case id, e.g. acme-capital")
    p.add_argument("--customer-name", help='display name, e.g. "Acme Capital LP"')
    p.add_argument("--max-hosts", type=int, help="host VM cap (>=1)")
    p.add_argument("--max-admin-users", type=int, help="admin-user cap (>=1)")
    p.add_argument("--tier", choices=TIERS, help="support tier")
    p.add_argument(
        "--features",
        help=f'comma-list from: {",".join(sorted(KNOWN_FEATURES))} (or "" for none)',
    )
    p.add_argument("--expires", help="YYYY-MM-DD, must be in the future")
    p.add_argument("--license-id", help="override the auto-generated LIC-YYYY-<hex>")
    p.add_argument(
        "--preset",
        choices=tuple(PRESETS.keys()),
        help="fill max-hosts/max-admin-users/tier/features from a preset",
    )
    p.add_argument(
        "--key-file",
        default=os.environ.get("FF_LICENSE_PRIVATE_KEY_FILE", "~/.orox/license-signing.key"),
        help="Ed25519 private key PEM (PKCS8). Default: ~/.orox/license-signing.key",
    )
    p.add_argument(
        "--out-dir",
        default=os.environ.get("FF_LICENSE_OUT_DIR", "~/.orox/licenses"),
        help="where to write <customer-id>.jwt (0400). Default: ~/.orox/licenses",
    )
    p.add_argument(
        "--stdout",
        dest="to_stdout",
        action="store_true",
        help="write JWT to stdout instead of a file (for legacy pipe-to-file)",
    )
    return p.parse_args(argv)


def _load_signing_key(path: Path) -> Ed25519PrivateKey:
    if not path.exists():
        raise FileNotFoundError(f"signing key not at {path}")
    pem = path.read_bytes()
    key = load_pem_private_key(pem, password=None)
    if not isinstance(key, Ed25519PrivateKey):
        raise ValueError(f"{path} is not an Ed25519 key (got {type(key).__name__})")
    return key


def main(argv: list[str]) -> int:
    cli = _parse_cli(argv)
    try:
        resolved = _interactive(cli)
    except KeyboardInterrupt:
        sys.stderr.write("\ncancelled.\n")
        return 130
    except ValueError as e:
        # A bad --flag value reaches here. Print a single friendly line,
        # no Python traceback (the user didn't write a bug — they passed
        # a bad value).
        sys.stderr.write(f"error: {e}\n")
        return 2
    except RuntimeError as e:
        # Missing flag in non-interactive mode.
        sys.stderr.write(f"error: {e}\n")
        sys.stderr.write("hint: re-run without --customer-id (or run in an interactive terminal) to be prompted.\n")
        return 2

    try:
        signing_key = _load_signing_key(resolved.key_file)
    except (FileNotFoundError, ValueError) as e:
        sys.stderr.write(f"error: {e}\n")
        return 3

    payload = _build_payload(resolved)
    jwt = _sign_jwt(payload, signing_key)

    # Summary to stderr — matches the shape of the TS script's output.
    summary = {
        "license_id":        resolved.license_id,
        "customer_id":       resolved.customer_id,
        "customer_name":     resolved.customer_name,
        "max_hosts":         resolved.max_hosts,
        "max_admin_users":   resolved.max_admin_users,
        "support_tier":      resolved.tier,
        "features":          resolved.features,
        "issued_at":         datetime.fromtimestamp(payload["iat"], timezone.utc).isoformat(),
        "expires_at":        resolved.expires.isoformat(),
        "length_chars":      len(jwt),
    }
    sys.stderr.write("\n")
    sys.stderr.write(json.dumps(summary, indent=2))
    sys.stderr.write("\n")

    # Write output.
    if resolved.to_stdout:
        sys.stdout.write(jwt + "\n")
    else:
        out_dir = resolved.out_path.parent
        out_dir.mkdir(parents=True, exist_ok=True)
        # Atomic-ish: write, chmod, rename. Prevents a half-written world-
        # readable file if we die mid-write.
        tmp = resolved.out_path.with_suffix(".jwt.tmp")
        tmp.write_text(jwt + "\n", encoding="utf-8")
        os.chmod(tmp, 0o400)
        tmp.replace(resolved.out_path)
        sys.stderr.write(f"\nwrote {resolved.out_path}\n")

    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
