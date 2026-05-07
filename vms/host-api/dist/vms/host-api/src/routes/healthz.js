"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.healthzRoutes = healthzRoutes;
async function healthzRoutes(app) {
    app.get('/healthz', async () => ({ ok: true }));
}
//# sourceMappingURL=healthz.js.map