import { describe, it, expect } from "vitest";
import { filterNavByRoles } from "../nav-items";
import { Role } from "../permissions";

const titles = (roles: Role[], features: string[] = []) =>
  filterNavByRoles(roles, features).map((i) => i.title);

describe("nav items gated by module flags", () => {
  it("hides IRAC when the irac flag is off, even for a holder of irac:read", () => {
    expect(titles([Role.CAE])).not.toContain("IRAC");
    expect(titles([Role.CAE], ["core"])).not.toContain("IRAC");
  });

  it("shows IRAC when the flag is on and the role holds irac:read", () => {
    expect(titles([Role.CAE], ["core", "irac"])).toContain("IRAC");
    expect(titles([Role.ACB_MEMBER], ["irac"])).toContain("IRAC");
    expect(titles([Role.LEAD_AUDITOR], ["irac"])).toContain("IRAC");
  });

  it("hides IRAC from roles without irac:read when the flag is on", () => {
    expect(titles([Role.FIELD_AUDITOR], ["irac"])).not.toContain("IRAC");
    expect(titles([Role.BRANCH_HEAD], ["irac"])).not.toContain("IRAC");
  });

  it("leaves core items unchanged by the flag list", () => {
    expect(titles([Role.CAE], ["irac"]).filter((t) => t !== "IRAC")).toEqual(
      titles([Role.CAE]),
    );
  });
});
