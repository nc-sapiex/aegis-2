import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listApplications } from "@/data-access/is-audit";
import { IsAuditHeader } from "@/components/is-audit/is-audit-header";
import { ApplicationRegister } from "@/components/is-audit/application-register";

export default async function IsAuditApplicationsPage() {
  const session = await requirePermission("is_audit:read");
  await requireFeature(MODULE_FLAGS.isAudit);
  const applications = await listApplications(session.user.tenantId);

  return (
    <div className="space-y-6">
      <IsAuditHeader
        title="IS / EDP audit"
        description="Application inventory: every system the bank runs, how critical it is, who supplies it, and when it was last audited and DR-tested."
      />
      <ApplicationRegister
        applications={applications}
        canManage={hasPermission(session.user.roles, "is_audit:manage")}
      />
    </div>
  );
}
