import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getChecklist } from "@/data-access/is-audit";
import { getChecklistTemplate } from "@/lib/is-checklist-templates";
import { ChecklistRegister } from "@/components/is-audit/checklist-register";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function IsAuditChecklistPage({
  params,
}: {
  params: Promise<{ checklistId: string }>;
}) {
  const { checklistId } = await params;
  const session = await requirePermission("is_audit:read");
  await requireFeature(MODULE_FLAGS.isAudit);
  if (!UUID.test(checklistId)) notFound();

  const checklist = await getChecklist(session.user.tenantId, checklistId);
  if (!checklist) notFound();
  const template = checklist.templateCode
    ? getChecklistTemplate(checklist.templateCode)
    : undefined;
  const roles = session.user.roles;

  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/is-audit/checklists"
          className="text-[13px] text-[color:hsl(var(--primary))] underline"
        >
          IS audit checklists
        </Link>
        <h1 className="mt-1 text-[27px]">{checklist.checklistName}</h1>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          {checklist.engagement?.auditNumber ?? "IS / EDP engagement"}
          {checklist.engagement?.branchName
            ? ` · ${checklist.engagement.branchName}`
            : ""}
          {template ? ` · ${template.reference}` : ""}
        </p>
      </div>
      <ChecklistRegister
        checklist={checklist}
        canManage={hasPermission(roles, "is_audit:manage")}
        canRaise={hasPermission(roles, "observation:create")}
      />
    </div>
  );
}
