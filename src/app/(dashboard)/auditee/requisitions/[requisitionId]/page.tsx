import { notFound } from "next/navigation";
import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { getRequisitionForBranch } from "@/data-access/requisitions";
import { BranchRequisition } from "@/components/requisitions/branch-requisition";
import { ChevronLeft } from "@/lib/icons";

interface PageProps {
  params: Promise<{ requisitionId: string }>;
}

/**
 * One requisition, as the branch answers it. The notification bell links
 * here as /auditee/requisitions/{requisitionId}; keep the path.
 */
export default async function BranchRequisitionPage({ params }: PageProps) {
  const { requisitionId } = await params;
  const session = await requirePermission("requisition:respond");

  const requisition = await getRequisitionForBranch(session, requisitionId);
  if (!requisition) notFound();

  return (
    <div className="space-y-4">
      <Link
        href="/auditee/requisitions"
        className="inline-flex items-center gap-1 text-[13px] text-[color:hsl(var(--muted-foreground))] hover:text-[color:hsl(var(--foreground))]"
      >
        <ChevronLeft className="h-4 w-4" />
        Requisitions
      </Link>
      <div>
        <h1 className="text-[27px]">
          {requisition.engagement.branchName ?? "Branch"}
        </h1>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          Pre-audit data requisition
          {requisition.engagement.auditNumber
            ? ` · ${requisition.engagement.auditNumber}`
            : ""}
        </p>
      </div>
      <BranchRequisition requisition={requisition} />
    </div>
  );
}
