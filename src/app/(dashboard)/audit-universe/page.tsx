import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listUniverseEntities } from "@/data-access/audit-universe";
import {
  AuditUniverseView,
  type UniverseView,
} from "@/components/audit-universe/audit-universe-view";

interface PageProps {
  searchParams: Promise<{ view?: string }>;
}

export default async function AuditUniversePage({ searchParams }: PageProps) {
  const session = await requirePermission("audit_universe:read");
  await requireFeature(MODULE_FLAGS.riskRegister);
  const { view } = await searchParams;
  const selected: UniverseView =
    view === "overdue" || view === "calendar" ? view : "all";

  const entities = await listUniverseEntities(session.user.tenantId);

  return (
    <AuditUniverseView
      entities={entities}
      asOfIso={new Date().toISOString()}
      view={selected}
      canManage={hasPermission(session.user.roles, "audit_universe:manage")}
    />
  );
}
