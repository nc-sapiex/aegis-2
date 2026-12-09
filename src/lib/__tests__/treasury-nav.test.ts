import { describe, it, expect } from "vitest";
import { filterNavByRoles } from "@/lib/nav-items";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import type { Role } from "@/generated/prisma/enums";

const hasTreasury = (roles: Role[], flags: string[]) =>
  filterNavByRoles(roles, flags).some((i) => i.href === "/treasury");

describe("treasury nav entry", () => {
  it("is hidden while the treasury flag is off", () => {
    expect(hasTreasury(["CAE"], [])).toBe(false);
    expect(hasTreasury(["CAE"], ["core"])).toBe(false);
  });

  it("shows for treasury readers once the flag is on", () => {
    for (const role of [
      "CAE",
      "AUDIT_MANAGER",
      "ACE_OFFICER",
      "RISK_HEAD",
      "ACB_MEMBER",
      "CONCURRENT_AUDITOR",
    ] as Role[]) {
      expect(hasTreasury([role], [MODULE_FLAGS.treasury])).toBe(true);
    }
  });

  it("stays hidden for roles without treasury:read", () => {
    expect(hasTreasury(["AUDITOR"], [MODULE_FLAGS.treasury])).toBe(false);
    expect(hasTreasury(["AUDITEE"], [MODULE_FLAGS.treasury])).toBe(false);
  });
});

describe("treasury permissions", () => {
  it("grants manage and certify per the shared rule", () => {
    expect(hasPermission(["AUDIT_MANAGER"], "treasury:manage")).toBe(true);
    expect(hasPermission(["AUDIT_MANAGER"], "treasury:certify")).toBe(false);
    expect(hasPermission(["CONCURRENT_AUDITOR"], "treasury:certify")).toBe(
      true,
    );
    expect(hasPermission(["CAE"], "treasury:certify")).toBe(true);
    expect(hasPermission(["ACB_MEMBER"], "treasury:manage")).toBe(false);
    expect(hasPermission(["RISK_HEAD"], "treasury:read")).toBe(true);
  });
});
