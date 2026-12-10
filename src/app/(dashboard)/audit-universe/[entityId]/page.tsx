import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getUniverseEntity } from "@/data-access/audit-universe";
import { UniverseEntityView } from "@/components/audit-universe/universe-entity-view";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PageProps {
  params: Promise<{ entityId: string }>;
}

export default async function UniverseEntityPage({ params }: PageProps) {
  const { entityId } = await params;
  const session = await requirePermission("audit_universe:read");
  await requireFeature(MODULE_FLAGS.riskRegister);
  if (!UUID.test(entityId)) notFound();

  const entity = await getUniverseEntity(session.user.tenantId, entityId);
  if (!entity) notFound();

  return (
    <UniverseEntityView
      entity={entity}
      asOfIso={new Date().toISOString()}
      canManage={hasPermission(session.user.roles, "audit_universe:manage")}
    />
  );
}
