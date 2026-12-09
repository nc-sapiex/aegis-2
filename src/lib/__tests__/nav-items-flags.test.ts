import { describe, it, expect } from "vitest";
import { filterNavByRoles } from "../nav-items";

const titles = (items: { title: string }[]) => items.map((i) => i.title);

describe("nav entries gated by module flags", () => {
  it("hides Quality when the quality flag is off, even with the permission", () => {
    expect(titles(filterNavByRoles(["CAE"]))).not.toContain("Quality");
    expect(titles(filterNavByRoles(["CAE"], ["core"]))).not.toContain(
      "Quality",
    );
  });

  it("shows Quality to qa_assessment:read holders when the flag is on", () => {
    for (const role of [
      "CAE",
      "AUDIT_MANAGER",
      "CEO",
      "ACE_OFFICER",
    ] as const) {
      expect(titles(filterNavByRoles([role], ["core", "quality"]))).toContain(
        "Quality",
      );
    }
  });

  it("keeps Quality from roles without qa_assessment:read", () => {
    expect(
      titles(filterNavByRoles(["AUDITOR", "BRANCH_HEAD"], ["quality"])),
    ).not.toContain("Quality");
  });
});
