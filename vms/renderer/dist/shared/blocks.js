"use strict";
// shared/blocks.ts — CANONICAL. admin/ and vms/host-api/ expose re-export
// shims (admin/src/types/blocks.ts, vms/host-api/src/types/blocks.ts). The
// renderer imports directly via relative path. .github/workflows/schema-drift.yml
// hashes this file + the shim content to catch accidental local forks.
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPPORTED_SCHEMA_VERSIONS = exports.SCHEMA_VERSION = void 0;
// Schema versions:
//   v1 — original 11 blocks; no `theme`.
//   v2 — adds SiteConfig.theme (site-level design system). Renderer must still
//        accept v1 configs by back-filling DEFAULT_THEME ("Classic Corporate").
//        Stage 3c (§12.3) additively expands the block catalogue — Text Section
//        gains variant/layout/image_ref, and seven new block types ship
//        (stats/team/gallery/logos/cta/schedule/embed). Schema version does
//        NOT bump: unknown types are skipped in the renderer for now, and
//        back-fill rules keep pre-3c configs rendering identically.
//        Stage 3d (§12.4) adds per-block CONTENT i18n — every text field is
//        widened to `string | LocalizedString`, and SiteConfig gains
//        `languages?`/`default_language?`. Still additive: plain strings and
//        configs without `languages` render identically to pre-3d.
exports.SCHEMA_VERSION = 2;
exports.SUPPORTED_SCHEMA_VERSIONS = [1, 2];
//# sourceMappingURL=blocks.js.map