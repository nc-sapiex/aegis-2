import { describe, it, expect } from "vitest";
import templates from "@/data/seed/concurrent-audit-templates.json";
import { ChecklistSchema, SCOPE_AREAS } from "@/lib/concurrent-audit-engine";

/**
 * The seeded RBI-aligned scope templates (SDD p.60) must load through the
 * same schema the admin editor saves with, and cover the areas the module
 * promises.
 */
describe("seeded concurrent audit templates", () => {
  it("every template has a known scope area and a valid checklist", () => {
    for (const t of templates) {
      expect(SCOPE_AREAS as readonly string[]).toContain(t.scopeArea);
      expect(t.name.length).toBeGreaterThan(0);
      const parsed = ChecklistSchema.safeParse(t.checklistItems);
      expect(
        parsed.success,
        `${t.scopeArea}: ${JSON.stringify(parsed.error?.issues)}`,
      ).toBe(true);
    }
  });

  it("covers cash, treasury, advances, deposits/KYC, off-balance sheet and revenue leakage", () => {
    const areas = new Set(templates.map((t) => t.scopeArea));
    for (const area of [
      "CASH",
      "INVESTMENTS",
      "ADVANCES",
      "DEPOSITS",
      "OFF_BS",
      "REVENUE_LEAKAGE",
    ]) {
      expect(areas.has(area)).toBe(true);
    }
  });

  it("covers sanction and disbursement under advances", () => {
    const advances = templates.find((t) => t.scopeArea === "ADVANCES")!;
    const text = advances.checklistItems
      .map((c) => c.text.toLowerCase())
      .join(" ");
    expect(text).toContain("sanction");
    expect(text).toContain("disburse");
  });

  it("uses checkpoint codes unique across all templates", () => {
    const codes = templates.flatMap((t) => t.checklistItems.map((c) => c.code));
    expect(new Set(codes).size).toBe(codes.length);
  });
});
