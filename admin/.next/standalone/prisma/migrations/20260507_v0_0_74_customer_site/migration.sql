-- v0.0.74 — Phase 5.3 customer connection registry. Encrypted-at-rest
-- credentials for web panels and VyOS routers, AAD bound to row id.

CREATE TABLE "CustomerSite" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "label" TEXT,
    "admin_vm_ip" TEXT,
    "host_vm_ips" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "web_panel_url" TEXT,
    "encrypted_web_panel_credentials" TEXT,
    "vyos_router_url" TEXT,
    "encrypted_vyos_credentials" TEXT,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerSite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerSite_customer_id_key" ON "CustomerSite"("customer_id");
