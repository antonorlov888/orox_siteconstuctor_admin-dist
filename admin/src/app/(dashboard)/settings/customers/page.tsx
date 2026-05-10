import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/session';
import { getCurrentRole } from '@/lib/roles';
import { getLocaleBundle } from '@/lib/ui-locale';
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
  const { s } = await getLocaleBundle();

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
      <h1>{s.pages.settingsCustomers}</h1>
      <div
        className="small"
        style={{
          padding: 12,
          marginBottom: 16,
          borderLeft: '3px solid var(--accent)',
          background: 'var(--bg-elev)',
          color: 'var(--fg)',
          lineHeight: 1.5,
          borderRadius: 'var(--radius)',
        }}
      >
        <p style={{ margin: 0, marginBottom: 6 }}>
          <strong>{s.pages.customersIntroP1Label}</strong>{' '}
          {s.pages.customersIntroP1Body}
        </p>
        <p style={{ margin: 0, marginBottom: 6 }}>
          <strong>{s.pages.customersIntroP2Label}</strong>
          <br />• {s.pages.customersIntroP2Hosts}
          <br />• {s.pages.customersIntroP2Users}
          <br />• {s.pages.customersIntroP2Customers}
        </p>
        <p style={{ margin: 0 }} className="dim">
          {s.pages.customersIntroP3}
        </p>
      </div>
      <CustomersClient
        strings={{
          addBtn: s.pages.customersAddBtn,
          cancel: s.pages.confirmCancel,
          empty: s.pages.customersEmpty,
        }}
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
