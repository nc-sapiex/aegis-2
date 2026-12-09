import { describe, expect, it } from "vitest";
import { filterNavByRoles } from "../nav-items";
import { hasPermission, Role } from "../permissions";
import { MODULE_FLAGS } from "../module-flags";

const governanceVisible = (roles: Role[], flags: string[]) =>
  filterNavByRoles(roles, flags).some((i) => i.href === "/governance");

describe("M20 governance access", () => {
  it("hides the Governance nav entry while the module flag is off", () => {
    expect(governanceVisible([Role.CAE], [])).toBe(false);
    expect(governanceVisible([Role.CAE], [MODULE_FLAGS.governance])).toBe(
      true,
    );
  });

  it("shows it to governance readers and managers only", () => {
    const on = [MODULE_FLAGS.governance];
    expect(governanceVisible([Role.ACB_MEMBER], on)).toBe(true);
    expect(governanceVisible([Role.CEO], on)).toBe(true);
    expect(governanceVisible([Role.SYSTEM_ADMIN], on)).toBe(true);
    expect(governanceVisible([Role.AUDITOR], on)).toBe(false);
    expect(governanceVisible([Role.AUDITEE], on)).toBe(false);
  });

  it("keeps the ACB member workspace read-only", () => {
    const acb = [Role.ACB_MEMBER];
    expect(hasPermission(acb, "board:workspace")).toBe(true);
    expect(hasPermission(acb, "committee:read")).toBe(true);
    expect(hasPermission(acb, "policy:read")).toBe(true);
    expect(hasPermission(acb, "committee:manage")).toBe(false);
    expect(hasPermission(acb, "policy:manage")).toBe(false);
    expect(hasPermission(acb, "board:reporting")).toBe(false);
  });

  it("lets the HIA run the module", () => {
    for (const p of [
      "committee:manage",
      "policy:manage",
      "board:agenda",
      "board:reporting",
    ] as const) {
      expect(hasPermission([Role.CAE], p)).toBe(true);
    }
  });
});
