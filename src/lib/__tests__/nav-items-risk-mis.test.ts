import { describe, expect, it } from "vitest";
import { filterNavByRoles } from "../nav-items";
import { Role, hasPermission } from "../permissions";

const titles = (roles: Role[], flags: string[] = []) =>
  filterNavByRoles(roles, flags).map((i) => i.title);

describe("Risk MIS nav entry", () => {
  it("is hidden when the risk_mis flag is off", () => {
    expect(titles([Role.RISK_HEAD])).not.toContain("Risk MIS");
    expect(titles([Role.CAE], ["core"])).not.toContain("Risk MIS");
  });

  it("shows for Risk Head, CAE, CEO, ACB member and lead auditor when on", () => {
    for (const role of [
      Role.RISK_HEAD,
      Role.CAE,
      Role.CEO,
      Role.ACB_MEMBER,
      Role.LEAD_AUDITOR,
    ]) {
      expect(titles([role], ["risk_mis"])).toContain("Risk MIS");
    }
  });

  it("stays hidden for roles with none of the Risk MIS permissions", () => {
    expect(titles([Role.AUDITOR], ["risk_mis"])).not.toContain("Risk MIS");
    expect(titles([Role.BRANCH_HEAD], ["risk_mis"])).not.toContain("Risk MIS");
  });

  it("leaves core entries unaffected by flags", () => {
    expect(titles([Role.CAE])).toEqual(
      titles([Role.CAE], ["risk_mis"]).filter((t) => t !== "Risk MIS"),
    );
  });
});

describe("Risk MIS grants", () => {
  it("risk_mis:manage goes to Risk Head and CAE only", () => {
    expect(hasPermission([Role.RISK_HEAD], "risk_mis:manage")).toBe(true);
    expect(hasPermission([Role.CAE], "risk_mis:manage")).toBe(true);
    expect(hasPermission([Role.CEO], "risk_mis:manage")).toBe(false);
    expect(hasPermission([Role.ACB_MEMBER], "risk_mis:manage")).toBe(false);
  });

  it("housekeeping:manage goes to the audit roles that record it", () => {
    for (const role of [Role.AUDIT_MANAGER, Role.CAE, Role.LEAD_AUDITOR]) {
      expect(hasPermission([role], "housekeeping:manage")).toBe(true);
    }
    expect(hasPermission([Role.RISK_HEAD], "housekeeping:manage")).toBe(false);
  });
});
