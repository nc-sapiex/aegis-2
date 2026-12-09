import { hasPermission, type Role } from "@/lib/permissions";
import type { RiskMisSection } from "./risk-mis-subnav";

/** Risk MIS sections a user may open, from their roles. */
export function visibleRiskMisSections(roles: Role[]): RiskMisSection[] {
  const out: RiskMisSection[] = ["overview"];
  if (hasPermission(roles, "risk_mis:read")) out.push("dashboards");
  if (hasPermission(roles, "housekeeping:read")) out.push("housekeeping");
  if (hasPermission(roles, "report:generate")) out.push("inspection-pack");
  return out;
}
