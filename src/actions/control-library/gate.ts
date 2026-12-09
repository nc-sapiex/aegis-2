import "server-only";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission, type Role } from "@/lib/permissions";

/** Shared result shape for every control-library action. Never thrown. */
export type ActionResult<T> =
  { success: true; data: T } | { success: false; error: string };

export const MODULE_OFF_ERROR =
  "The control library module is not enabled for this bank.";

/** True when the tenant has the control library module switched on. */
export function controlLibraryEnabled(tenantId: string): Promise<boolean> {
  return isFeatureEnabled(tenantId, MODULE_FLAGS.controlLibrary);
}

/**
 * Who may generate, extend or reassign an engagement's work program: a
 * work-program executor who also plans the engagement (audit_execution:
 * manage_team, the lead auditor) or curates the library (control_library:
 * manage, the audit manager). Field and IS auditors execute but do not plan.
 */
export function canPlanWorkProgram(roles: Role[]): boolean {
  return (
    hasPermission(roles, "work_program:execute") &&
    (hasPermission(roles, "audit_execution:manage_team") ||
      hasPermission(roles, "control_library:manage"))
  );
}

/**
 * Library curators (control_library:manage) oversee every engagement and are
 * not enrolled on audit teams, so the team check does not apply to them.
 */
export function isTenantWideOverseer(roles: Role[]): boolean {
  return hasPermission(roles, "control_library:manage");
}
