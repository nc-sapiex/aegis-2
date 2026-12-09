import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  listAssignments,
  listBranchOptions,
  listConcurrentAuditors,
  listTemplates,
} from "@/data-access/concurrent-audit";
import { ConcurrentAuditNav } from "@/components/concurrent-audit/module-nav";
import { AssignmentManager } from "@/components/concurrent-audit/assignment-manager";

/**
 * Concurrent audit assignments: auditor or CA firm on a branch or HO
 * function, weekly or monthly, against chosen scope templates.
 */
export default async function ConcurrentAssignmentsPage() {
  const session = await requirePermission("concurrent_audit:manage");
  await requireFeature(MODULE_FLAGS.concurrentAudit);

  const [assignments, auditors, branches, templates] = await Promise.all([
    listAssignments(session),
    listConcurrentAuditors(session),
    listBranchOptions(session),
    listTemplates(session, { activeOnly: true }),
  ]);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-[27px]">Concurrent audit assignments</h1>
        <p className="text-[13px] text-[color:var(--muted-foreground)]">
          A concurrent auditor sees and records only the branches and functions
          assigned here.
        </p>
        <ConcurrentAuditNav current="/concurrent-audit/assignments" canManage />
      </div>
      <AssignmentManager
        assignments={assignments}
        auditors={auditors.map((a) => ({
          id: a.id,
          label: `${a.name} · ${a.email}`,
        }))}
        branches={branches}
        templates={templates.map(({ id, scopeArea, name }) => ({
          id,
          scopeArea,
          name,
        }))}
        today={new Date().toISOString().slice(0, 10)}
      />
    </div>
  );
}
