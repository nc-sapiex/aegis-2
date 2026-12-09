import { describe, expect, it } from "vitest";
import { filterNavByRoles } from "../nav-items";
import { MODULE_FLAGS } from "../module-flags";

describe("filterNavByRoles — module flags", () => {
  const titles = (
    roles: Parameters<typeof filterNavByRoles>[0],
    f?: string[],
  ) => filterNavByRoles(roles, f).map((i) => i.title);

  it("hides Controls while the control_library flag is off", () => {
    expect(titles(["CAE"])).not.toContain("Controls");
    expect(titles(["CAE"], ["core"])).not.toContain("Controls");
  });

  it("shows Controls to library readers once the flag is on", () => {
    const on = ["core", MODULE_FLAGS.controlLibrary];
    for (const role of [
      "CAE",
      "AUDIT_MANAGER",
      "CEO",
      "LEAD_AUDITOR",
      "FIELD_AUDITOR",
      "RISK_HEAD",
    ] as const) {
      expect(titles([role], on)).toContain("Controls");
    }
  });

  it("never shows Controls to a role without control_library:read", () => {
    const on = ["core", MODULE_FLAGS.controlLibrary];
    expect(titles(["AUDITEE"], on)).not.toContain("Controls");
    expect(titles(["BRANCH_HEAD"], on)).not.toContain("Controls");
  });
});
