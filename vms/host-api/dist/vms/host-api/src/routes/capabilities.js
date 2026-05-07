"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.capabilitiesRoutes = capabilitiesRoutes;
const config_1 = require("../config");
const blocks_1 = require("../types/blocks");
async function capabilitiesRoutes(app) {
    app.get('/capabilities', async () => {
        const cfg = (0, config_1.loadConfig)();
        return {
            renderer_version: cfg.rendererVersion,
            // Both v1 and v2 are accepted. v1 configs render with DEFAULT_THEME.
            supported_schema_versions: [...blocks_1.SUPPORTED_SCHEMA_VERSIONS],
        };
    });
}
//# sourceMappingURL=capabilities.js.map