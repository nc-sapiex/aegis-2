import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { listRequisitionsForBranch } from "@/data-access/requisitions";
import { progressLabel, requisitionStatusWord } from "@/lib/requisition-rules";
import { formatDate } from "@/lib/utils";

/**
 * Requisitions sent to the Branch Head's branches (SDD M2). Only sent and
 * closed requisitions for branches in the user's UserBranchAssignment.
 */
export default async function BranchRequisitionsPage() {
  const session = await requirePermission("requisition:respond");
  const requisitions = await listRequisitionsForBranch(session);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[27px]">Requisitions</h1>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          Documents and data the audit team needs from your branch before
          fieldwork.
        </p>
      </div>

      {requisitions.length === 0 ? (
        <p className="border-t border-[color:hsl(var(--foreground))] pt-3 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          No requisitions have been sent to your branch.
        </p>
      ) : (
        <table className="w-full border-collapse text-[13px] tabular-nums">
          <thead>
            <tr className="border-y border-[color:hsl(var(--foreground))] text-left text-[12px] text-[color:hsl(var(--muted-foreground))]">
              <th className="px-1.5 py-2 font-normal">Branch</th>
              <th className="px-1.5 py-2 font-normal">Audit</th>
              <th className="px-1.5 py-2 font-normal">Due</th>
              <th className="px-1.5 py-2 font-normal">Received</th>
              <th className="px-1.5 py-2 font-normal">Status</th>
            </tr>
          </thead>
          <tbody>
            {requisitions.map((r) => (
              <tr
                key={r.id}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className="px-1.5 py-2.5">
                  <Link
                    href={`/auditee/requisitions/${r.id}`}
                    className="text-[color:hsl(var(--primary))] underline"
                  >
                    {r.branchName ?? "Branch"}
                  </Link>
                </td>
                <td className="px-1.5 py-2.5 text-[color:hsl(var(--muted-foreground))]">
                  {r.auditNumber ?? "—"}
                </td>
                <td className="px-1.5 py-2.5">{formatDate(r.dueDate)}</td>
                <td className="px-1.5 py-2.5">
                  {progressLabel(r.progress).replace("Requisition: ", "")}
                </td>
                <td className="px-1.5 py-2.5 text-[11px] tracking-[0.06em] uppercase">
                  {r.progress.returned > 0 && r.status === "SENT" ? (
                    <span className="text-[color:hsl(var(--warning))]">
                      {r.progress.returned} returned
                    </span>
                  ) : (
                    requisitionStatusWord(r.status)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
