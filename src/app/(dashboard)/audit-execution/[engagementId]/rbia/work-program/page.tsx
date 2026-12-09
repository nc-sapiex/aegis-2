import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { getEngagementWithTeam } from "@/data-access/audit-execution";
import {
  getControlFormOptions,
  getObservationModuleOptions,
  getWorkProgram,
} from "@/data-access/control-library";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { WorkProgramRegister } from "@/components/control-library/work-program-register";

interface PageProps {
  params: Promise<{ engagementId: string }>;
}

/**
 * Work program tab (SDD M9): the engagement's control tests, generated from
 * the control library, executed and concluded here. Behind the
 * control_library module flag.
 */
export default async function WorkProgramPage({ params }: PageProps) {
  const session = await requirePermission("work_program:read");
  await requireFeature(MODULE_FLAGS.controlLibrary);
  const { engagementId } = await params;

  const engagement = await getEngagementWithTeam(session, engagementId);
  if (!engagement) notFound();

  const tenantId = session.user.tenantId;
  const roles = session.user.roles;
  const canExecute = hasPermission(roles, "work_program:execute");
  const canPlan =
    canExecute &&
    (hasPermission(roles, "audit_execution:manage_team") ||
      hasPermission(roles, "control_library:manage"));
  const canRaise = canExecute && hasPermission(roles, "observation:create");

  const [items, options, modules] = await Promise.all([
    getWorkProgram(tenantId, engagementId),
    getControlFormOptions(tenantId),
    canRaise ? getObservationModuleOptions(tenantId) : Promise.resolve([]),
  ]);

  const assignees = engagement.teamMembers.map((m) => ({
    id: m.user.id,
    label: m.user.name ?? m.user.email,
  }));

  return (
    <WorkProgramRegister
      engagementId={engagementId}
      items={items}
      assignees={assignees}
      modules={modules}
      processAreas={options.processAreas}
      canPlan={canPlan}
      canExecute={canExecute}
      canRaise={canRaise}
      closed={
        engagement.status === "COMPLETED" || engagement.status === "CANCELLED"
      }
      currentUserId={session.user.id}
    />
  );
}
