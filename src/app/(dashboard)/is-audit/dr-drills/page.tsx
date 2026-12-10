import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listApplicationOptions, listDrDrills } from "@/data-access/is-audit";
import { IsAuditHeader } from "@/components/is-audit/is-audit-header";
import { DrDrillRegister } from "@/components/is-audit/dr-drill-register";

export default async function IsAuditDrDrillsPage() {
  const session = await requirePermission("is_audit:read");
  await requireFeature(MODULE_FLAGS.isAudit);
  const tenantId = session.user.tenantId;
  const [drills, applications] = await Promise.all([
    listDrDrills(tenantId),
    listApplicationOptions(tenantId),
  ]);

  return (
    <div className="space-y-6">
      <IsAuditHeader
        title="DR drills"
        description="Disaster-recovery drills per application: planned and conducted dates, RTO and RPO achieved against target, and issues found."
      />
      <DrDrillRegister
        drills={drills}
        applications={applications}
        canManage={hasPermission(session.user.roles, "is_audit:manage")}
      />
    </div>
  );
}
