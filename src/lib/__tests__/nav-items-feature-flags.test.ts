import { describe, it, expect } from "vitest";
import { filterNavByRoles } from "../nav-items";
import { Role } from "../permissions";
import { MODULE_FLAGS } from "../module-flags";

describe("filterNavByRoles — module flags", () => {
  it("hides the Regulatory Hub when the flag is off", () => {
    const titles = filterNavByRoles([Role.CAE]).map((i) => i.title);
    expect(titles).not.toContain("Regulatory Hub");
  });

  it("shows it to a permitted role when the flag is on", () => {
    const titles = filterNavByRoles(
      [Role.CAE],
      [MODULE_FLAGS.regulatoryHub],
    ).map((i) => i.title);
    expect(titles).toContain("Regulatory Hub");
  });

  it("keeps it hidden from a role without regulatory:read", () => {
    const titles = filterNavByRoles(
      [Role.AUDITOR],
      [MODULE_FLAGS.regulatoryHub],
    ).map((i) => i.title);
    expect(titles).not.toContain("Regulatory Hub");
  });
});
