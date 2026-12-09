import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  listApplicationOptions,
  listVendorAssessments,
} from "@/data-access/is-audit";
import { IsAuditHeader } from "@/components/is-audit/is-audit-header";
import { VendorRegister } from "@/components/is-audit/vendor-register";

export default async function IsAuditVendorsPage() {
  const session = await requirePermission("is_audit:read");
  await requireFeature(MODULE_FLAGS.isAudit);
  const tenantId = session.user.tenantId;
  const [assessments, applications] = await Promise.all([
    listVendorAssessments(tenantId),
    listApplicationOptions(tenantId),
  ]);

  return (
    <div className="space-y-6">
      <IsAuditHeader
        title="Vendor risk"
        description="Outsourced IT arrangements assessed for audit rights, data location, exit and continuity readiness, and SLA performance."
      />
      <VendorRegister
        assessments={assessments}
        applications={applications}
        canManage={hasPermission(session.user.roles, "is_audit:manage")}
      />
    </div>
  );
}
