import { describe, expect, it } from "vitest";
import { filterNavByRoles } from "../nav-items";

const titles = (roles: Parameters<typeof filterNavByRoles>[0], f?: string[]) =>
  filterNavByRoles(roles, f).map((i) => i.title);

describe("module-flag gated nav entries", () => {
  it("hides the risk register and audit universe while the flag is off", () => {
    expect(titles(["RISK_HEAD"])).not.toContain("Risk Register");
    expect(titles(["CAE"])).not.toContain("Audit Universe");
  });

  it("shows them to permitted roles once the flag is on", () => {
    expect(titles(["RISK_HEAD"], ["risk_register"])).toEqual(
      expect.arrayContaining(["Risk Register", "Audit Universe"]),
    );
    expect(titles(["CAE"], ["risk_register"])).toEqual(
      expect.arrayContaining(["Risk Register", "Audit Universe"]),
    );
  });

  it("never shows them to a role without the read permission", () => {
    expect(titles(["AUDITOR"], ["risk_register"])).not.toContain(
      "Risk Register",
    );
    expect(titles(["AUDITEE"], ["risk_register"])).not.toContain(
      "Audit Universe",
    );
  });
});
