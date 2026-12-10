import { describe, it, expect } from "vitest";
import { Role, hasPermission } from "@/lib/permissions";
import { filterNavByRoles } from "@/lib/nav-items";
import { MODULE_FLAGS } from "@/lib/module-flags";

describe("M15 concurrent audit permissions", () => {
  it("CAE and audit manager manage templates and assignments", () => {
    for (const role of [Role.CAE, Role.AUDIT_MANAGER]) {
      expect(hasPermission([role], "concurrent_audit:manage")).toBe(true);
      expect(hasPermission([role], "concurrent_audit:read")).toBe(true);
    }
  });

  it("the concurrent auditor executes but does not manage", () => {
    expect(
      hasPermission([Role.CONCURRENT_AUDITOR], "concurrent_audit:execute"),
    ).toBe(true);
    expect(
      hasPermission([Role.CONCURRENT_AUDITOR], "concurrent_audit:manage"),
    ).toBe(false);
  });

  it("ACB members read (serious irregularities on the ACB view)", () => {
    expect(hasPermission([Role.ACB_MEMBER], "concurrent_audit:read")).toBe(
      true,
    );
    expect(hasPermission([Role.ACB_MEMBER], "concurrent_audit:execute")).toBe(
      false,
    );
  });
});

describe("Concurrent Audit nav entry", () => {
  const titles = (roles: Role[], flags: string[]) =>
    filterNavByRoles(roles, flags).map((i) => i.title);

  it("is hidden while the module flag is off", () => {
    expect(titles([Role.CONCURRENT_AUDITOR], [])).not.toContain(
      "Concurrent Audit",
    );
  });

  it("shows for permitted roles once the flag is on", () => {
    const flags = [MODULE_FLAGS.concurrentAudit];
    expect(titles([Role.CONCURRENT_AUDITOR], flags)).toContain(
      "Concurrent Audit",
    );
    expect(titles([Role.CAE], flags)).toContain("Concurrent Audit");
  });

  it("stays hidden for roles without concurrent_audit:read", () => {
    expect(
      titles([Role.AUDITOR], [MODULE_FLAGS.concurrentAudit]),
    ).not.toContain("Concurrent Audit");
  });
});
