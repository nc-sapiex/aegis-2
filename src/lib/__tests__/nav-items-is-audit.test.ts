import { describe, it, expect } from "vitest";
import { filterNavByRoles } from "../nav-items";
import { Role } from "../permissions";
import { MODULE_FLAGS } from "../module-flags";

const hrefs = (roles: Role[], features?: string[]) =>
  filterNavByRoles(roles, features).map((i) => i.href);

describe("IS Audit nav entry", () => {
  it("is hidden while the is_audit flag is off", () => {
    expect(hrefs([Role.IS_AUDITOR])).not.toContain("/is-audit");
    expect(hrefs([Role.IS_AUDITOR], ["core"])).not.toContain("/is-audit");
  });

  it("shows for an IS auditor once the flag is on", () => {
    expect(hrefs([Role.IS_AUDITOR], [MODULE_FLAGS.isAudit])).toContain(
      "/is-audit",
    );
  });

  it("shows for the CAE (read) but not for a field auditor", () => {
    expect(hrefs([Role.CAE], [MODULE_FLAGS.isAudit])).toContain("/is-audit");
    expect(hrefs([Role.FIELD_AUDITOR], [MODULE_FLAGS.isAudit])).not.toContain(
      "/is-audit",
    );
  });
});
