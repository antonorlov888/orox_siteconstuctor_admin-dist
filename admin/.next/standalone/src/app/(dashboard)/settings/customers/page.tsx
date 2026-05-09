import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import CustomersClient from './CustomersClient';

export const dynamic = 'force-dynamic';

/**
 * v0.0.74 — Phase 5.3 customer registry. Superadmin-only — the contents
 * (web-panel + VyOS router credentials, customer VM IPs) are sensitive
 * even though the secrets themselves are encrypted at rest.
 */
export default async function CustomersPage() {
  const uid = await requireUserId();
  const role = await getCurrentRole(uid);
  if (role !== 'superadmin') redirect('/dashboard');

  const rows = await prisma.customerSite.findMany({
    orderBy: { created_at: 'desc' },
    select: {
      id: true,
      customer_id: true,
      label: true,
      admin_vm_ip: true,
      host_vm_ips: true,
      web_panel_url: true,
      vyos_router_url: true,
      notes: true,
      created_at: true,
      updated_at: true,
      encrypted_web_panel_credentials: true,
      encrypted_vyos_credentials: true,
    },
  });

  return (
    <>
      <h1>Customers</h1>
      <p className="dim small">
        Operator registry of customer VMs, edge routers, and hosting panels.
        Credentials are AES-256-GCM encrypted at rest with AAD bound to row.id.
      </p>
      <CustomersClient
        initial={rows.map((r) => ({
          id: r.id,
          customer_id: r.customer_id,
          label: r.label,
          admin_vm_ip: r.admin_vm_ip,
          host_vm_ips: r.host_vm_ips,
          web_panel_url: r.web_panel_url,
          vyos_router_url: r.vyos_router_url,
          notes: r.notes,
          created_at: r.created_at.toISOString(),
          updated_at: r.updated_at.toISOString(),
          has_web_panel_credentials: r.encrypted_web_panel_credentials != null,
          has_vyos_credentials: r.encrypted_vyos_credentials != null,
        }))}
      />
    </>
  );
}
