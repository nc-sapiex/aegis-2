import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { hasPermission } from "@/lib/permissions";
import { getEngagementWithTeam } from "@/data-access/audit-execution";
import { getRequisitionForEngagement } from "@/data-access/requisitions";
import { requireTeamMembership } from "@/data-access/access-guards";
import { canStartRequisition } from "@/lib/requisition-rules";
import {
  AuditorRequisition,
  StartRequisition,
} from "@/components/requisitions/auditor-requisition";

interface PageProps {
  params: Promise<{ engagementId: string }>;
}

/**
 * Requisition tab: the pre-audit data requisition sent to the branch (SDD M2).
 *
 * Anyone with requisition:read sees it; requisition:manage holders on the
 * engagement's audit team (or CAE / Audit Manager, tenant-wide) start, edit,
 * send, review and close it — the same scope the actions enforce.
 */
export default async function RequisitionPage({ params }: PageProps) {
  const { engagementId } = await params;
  const session = await requirePermission("requisition:read");
  const roles = session.user.roles;

  const engagement = await getEngagementWithTeam(session, engagementId);
  if (!engagement) notFound();

  const requisition = await getRequisitionForEngagement(session, engagementId);

  let canManage = hasPermission(roles, "requisition:manage");
  if (canManage && !roles.includes("CAE") && !roles.includes("AUDIT_MANAGER")) {
    const team = await requireTeamMembership(
      { userId: session.user.id, tenantId: session.user.tenantId },
      engagementId,
    );
    canManage = team.ok;
  }

  const start = canStartRequisition({
    engagementStatus: engagement.status,
    branchId: engagement.branchId,
  });

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[17px]">
          Pre-audit data requisition
          {engagement.branch ? ` — ${engagement.branch.name}` : ""}
        </h2>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          Documents and data the branch must have ready before fieldwork.
        </p>
      </div>

      {requisition ? (
        <AuditorRequisition requisition={requisition} canManage={canManage} />
      ) : !engagement.branchId ? (
        <p className="border-t border-[color:hsl(var(--foreground))] pt-3 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          {start.ok ? "" : start.error}
        </p>
      ) : canManage ? (
        <StartRequisition
          engagementId={engagementId}
          disabledReason={start.ok ? null : start.error}
        />
      ) : (
        <p className="border-t border-[color:hsl(var(--foreground))] pt-3 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          No requisition has been started for this engagement.
        </p>
      )}
    </div>
  );
}
