"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.capabilitiesRoutes = capabilitiesRoutes;
const config_1 = require("../config");
const blocks_1 = require("../types/blocks");
const cert_state_1 = require("../lib/cert-state");
async function capabilitiesRoutes(app) {
    app.get('/capabilities', async () => {
        const cfg = (0, config_1.loadConfig)();
        // v0.0.75 — surface the soonest cert expiry so admin can banner before
        // the cert dies. ff-cert-check writes /var/lib/ff-host/cert_expiry.json
        // daily; missing file = "no signal" (admin treats null as "unknown").
        const cert = (0, cert_state_1.readCertExpiry)();
        return {
            renderer_version: cfg.rendererVersion,
            // Both v1 and v2 are accepted. v1 configs render with DEFAULT_THEME.
            supported_schema_versions: [...blocks_1.SUPPORTED_SCHEMA_VERSIONS],
            cert_expires_at: cert?.soonest_expires_at ?? null,
            cert_min_days_remaining: cert?.min_days_remaining ?? null,
            cert_checked_at: cert?.checked_at ?? null,
        };
    });
}
//# sourceMappingURL=capabilities.js.map