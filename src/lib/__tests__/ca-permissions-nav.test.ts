import { describe, it, expect } from "vitest";
import { Role, hasPermission } from "@/lib/permissions";
import { filterNavByRoles } from "@/lib/nav-items";
import { MODULE_FLAGS } from "@/lib/module-flags";

describe("continuous auditing permissions", () => {
  const grants: Record<"ca:read" | "ca:manage" | "ca:triage", Role[]> = {
    "ca:read": [
      Role.CAE,
      Role.AUDIT_MANAGER,
      Role.LEAD_AUDITOR,
      Role.ACE_OFFICER,
      Role.RISK_HEAD,
    ],
    "ca:manage": [Role.CAE, Role.AUDIT_MANAGER],
    "ca:triage": [Role.CAE, Role.AUDIT_MANAGER, Role.LEAD_AUDITOR],
  };

  it.each(Object.entries(grants))(
    "%s is held by exactly the granted roles",
    (permission, roles) => {
      const holders = Object.values(Role).filter((r) =>
        hasPermission([r], permission as keyof typeof grants),
      );
      expect(holders.sort()).toEqual([...roles].sort());
    },
  );
});

describe("continuous auditing nav entry", () => {
  const titles = (roles: Role[], flags: string[] = []) =>
    filterNavByRoles(roles, flags).map((i) => i.title);

  it("is hidden while the module flag is off", () => {
    expect(titles([Role.CAE])).not.toContain("Continuous Auditing");
  });

  it("shows for a ca:read holder once the flag is on", () => {
    expect(
      titles([Role.RISK_HEAD], [MODULE_FLAGS.continuousAuditing]),
    ).toContain("Continuous Auditing");
    expect(
      titles([Role.LEAD_AUDITOR], [MODULE_FLAGS.continuousAuditing]),
    ).toContain("Continuous Auditing");
  });

  it("stays hidden from roles without ca:read even with the flag on", () => {
    expect(
      titles([Role.AUDITOR], [MODULE_FLAGS.continuousAuditing]),
    ).not.toContain("Continuous Auditing");
  });
});
