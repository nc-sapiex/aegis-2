import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  listApplicationOptions,
  listIsEngagements,
} from "@/data-access/is-audit";
import { IS_CHECKLIST_TEMPLATES } from "@/lib/is-checklist-templates";
import { IsAuditHeader } from "@/components/is-audit/is-audit-header";
import { ChecklistList } from "@/components/is-audit/checklist-list";

export default async function IsAuditChecklistsPage() {
  const session = await requirePermission("is_audit:read");
  await requireFeature(MODULE_FLAGS.isAudit);
  const tenantId = session.user.tenantId;
  const [engagements, applications] = await Promise.all([
    listIsEngagements(tenantId),
    listApplicationOptions(tenantId),
  ]);

  return (
    <div className="space-y-6">
      <IsAuditHeader
        title="IS audit checklists"
        description="RBI-aligned control checklists answered per IS / EDP engagement, with evidence; exceptions become observations."
      />
      <ChecklistList
        engagements={engagements}
        applications={applications}
        templates={IS_CHECKLIST_TEMPLATES.map((t) => ({
          code: t.code,
          name: t.name,
          category: t.category,
          itemCount: t.items.length,
        }))}
        canManage={hasPermission(session.user.roles, "is_audit:manage")}
      />
    </div>
  );
}
