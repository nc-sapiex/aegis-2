import { describe, expect, it } from "vitest";
import { filterNavByRoles } from "../nav-items";
import { MODULE_FLAGS } from "../module-flags";

const titles = (items: { title: string }[]) => items.map((i) => i.title);

describe("flag-gated nav items", () => {
  it("hides Issues while the module flag is off", () => {
    expect(titles(filterNavByRoles(["CAE"]))).not.toContain("Issues");
  });

  it("shows Issues to an issue:read holder once the flag is on", () => {
    for (const role of [
      "CAE",
      "AUDIT_MANAGER",
      "RISK_HEAD",
      "ACB_MEMBER",
    ] as const) {
      expect(titles(filterNavByRoles([role], [MODULE_FLAGS.issues]))).toContain(
        "Issues",
      );
    }
  });

  it("never shows Issues to a role without issue:read", () => {
    expect(
      titles(filterNavByRoles(["AUDITEE"], [MODULE_FLAGS.issues])),
    ).not.toContain("Issues");
  });
});

describe("filterNavByRoles — module flags", () => {
  it("hides Insights when the ai_analytics flag is off", () => {
    const titles = filterNavByRoles(["CAE"]).map((i) => i.title);
    expect(titles).not.toContain("Insights");
  });

  it("shows Insights to a CAE when the flag is on", () => {
    const titles = filterNavByRoles(["CAE"], [MODULE_FLAGS.aiAnalytics]).map(
      (i) => i.title,
    );
    expect(titles).toContain("Insights");
  });

  it("hides Insights from a role without ai_insights:read even with the flag on", () => {
    const titles = filterNavByRoles(["CCO"], [MODULE_FLAGS.aiAnalytics]).map(
      (i) => i.title,
    );
    expect(titles).not.toContain("Insights");
  });

  it("shows Insights to every granted role", () => {
    for (const role of [
      "CAE",
      "AUDIT_MANAGER",
      "LEAD_AUDITOR",
      "FIELD_AUDITOR",
      "RISK_HEAD",
    ] as const) {
      const titles = filterNavByRoles([role], [MODULE_FLAGS.aiAnalytics]).map(
        (i) => i.title,
      );
      expect(titles, role).toContain("Insights");
    }
  });
});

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
