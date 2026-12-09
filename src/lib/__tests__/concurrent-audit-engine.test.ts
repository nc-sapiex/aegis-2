import { describe, it, expect } from "vitest";
import {
  ChecklistSchema,
  parseChecklist,
  periodContaining,
  previousPeriod,
  nextPeriod,
  periodLabel,
  isIsoDate,
  isPeriodWithinAssignment,
  validateEntry,
  canChangeEntry,
  shouldEscalate,
  escalationRecipients,
  summarizeEntries,
  persistentExceptions,
  scopeAreaLabel,
} from "@/lib/concurrent-audit-engine";

describe("checklists", () => {
  it("parses stored checkpoints and drops malformed or duplicate rows", () => {
    expect(
      parseChecklist([
        { code: "C1", text: "Retention limit compliance" },
        { code: "", text: "no code" },
        { code: "C1", text: "duplicate code" },
        "junk",
        { code: "C2", text: "ATM reconciliation" },
      ]),
    ).toEqual([
      { code: "C1", text: "Retention limit compliance" },
      { code: "C2", text: "ATM reconciliation" },
    ]);
    expect(parseChecklist(null)).toEqual([]);
  });

  it("rejects duplicate codes and empty checklists on edit", () => {
    expect(ChecklistSchema.safeParse([]).success).toBe(false);
    expect(
      ChecklistSchema.safeParse([
        { code: "A", text: "First check" },
        { code: "A", text: "Second check" },
      ]).success,
    ).toBe(false);
  });

  it("labels known scope areas and passes unknown ones through", () => {
    expect(scopeAreaLabel("OFF_BS")).toBe("Off-balance sheet");
    expect(scopeAreaLabel("CUSTOM")).toBe("CUSTOM");
  });
});

describe("periods", () => {
  it("validates ISO dates strictly", () => {
    expect(isIsoDate("2026-12-09")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("09/12/2026")).toBe(false);
  });

  it("finds the calendar month", () => {
    expect(periodContaining("2026-12-09", "MONTHLY")).toEqual({
      start: "2026-12-01",
      end: "2026-12-31",
    });
    expect(periodContaining("2028-02-15", "MONTHLY").end).toBe("2028-02-29");
  });

  it("finds the Monday-to-Sunday week", () => {
    // 2026-12-09 is a Wednesday.
    expect(periodContaining("2026-12-09", "WEEKLY")).toEqual({
      start: "2026-12-07",
      end: "2026-12-13",
    });
    expect(periodContaining("2026-12-13", "WEEKLY").start).toBe("2026-12-07");
    expect(periodContaining("2026-12-14", "WEEKLY").start).toBe("2026-12-14");
  });

  it("steps backwards and forwards across year ends", () => {
    const jan = periodContaining("2027-01-10", "MONTHLY");
    expect(previousPeriod(jan, "MONTHLY")).toEqual({
      start: "2026-12-01",
      end: "2026-12-31",
    });
    const week = periodContaining("2026-12-30", "WEEKLY");
    expect(nextPeriod(week, "WEEKLY").start).toBe("2027-01-04");
  });

  it("labels periods", () => {
    expect(
      periodLabel({ start: "2026-12-01", end: "2026-12-31" }, "MONTHLY"),
    ).toBe("Dec 2026");
    expect(
      periodLabel({ start: "2026-12-07", end: "2026-12-13" }, "WEEKLY"),
    ).toBe("Week of 07 Dec 2026");
  });

  it("keeps work inside the assignment window and out of the future", () => {
    const a = { startDate: "2026-10-01", endDate: "2027-03-31" };
    const dec = { start: "2026-12-01", end: "2026-12-31" };
    expect(isPeriodWithinAssignment(dec, a, "2026-12-09")).toBe(true);
    expect(
      isPeriodWithinAssignment(
        { start: "2026-09-01", end: "2026-09-30" },
        a,
        "2026-12-09",
      ),
    ).toBe(false);
    expect(
      isPeriodWithinAssignment(
        { start: "2027-01-01", end: "2027-01-31" },
        a,
        "2026-12-09",
      ),
    ).toBe(false);
    expect(
      isPeriodWithinAssignment(
        { start: "2027-04-01", end: "2027-04-30" },
        a,
        "2027-05-01",
      ),
    ).toBe(false);
  });
});

describe("validateEntry", () => {
  it("accepts a bare satisfactory mark", () => {
    expect(
      validateEntry({ status: "SATISFACTORY", remarks: null, amount: null }),
    ).toEqual({ ok: true });
  });

  it("requires remarks for exceptions and serious irregularities", () => {
    for (const status of ["EXCEPTION", "SERIOUS_IRREGULARITY"] as const) {
      expect(
        validateEntry({ status, remarks: "  short ", amount: null }).ok,
      ).toBe(false);
      expect(
        validateEntry({
          status,
          remarks: "Vault cash over the limit",
          amount: null,
        }).ok,
      ).toBe(true);
    }
  });

  it("rejects negative, oversized or sub-paisa amounts", () => {
    const base = {
      status: "EXCEPTION" as const,
      remarks: "Detail enough here",
    };
    expect(validateEntry({ ...base, amount: -1 }).ok).toBe(false);
    expect(validateEntry({ ...base, amount: 1e16 }).ok).toBe(false);
    expect(validateEntry({ ...base, amount: 10.005 }).ok).toBe(false);
    expect(validateEntry({ ...base, amount: 12345.67 }).ok).toBe(true);
    expect(validateEntry({ ...base, amount: 0 }).ok).toBe(true);
  });
});

describe("escalation", () => {
  it("escalates once, on the first serious mark", () => {
    expect(
      shouldEscalate({
        nextStatus: "SERIOUS_IRREGULARITY",
        alreadyEscalated: false,
      }),
    ).toBe(true);
    expect(
      shouldEscalate({
        nextStatus: "SERIOUS_IRREGULARITY",
        alreadyEscalated: true,
      }),
    ).toBe(false);
    expect(
      shouldEscalate({ nextStatus: "EXCEPTION", alreadyEscalated: false }),
    ).toBe(false);
  });

  it("locks escalated entries and submitted periods", () => {
    expect(canChangeEntry({ periodStatus: "OPEN", escalated: false }).ok).toBe(
      true,
    );
    expect(canChangeEntry({ periodStatus: "OPEN", escalated: true }).ok).toBe(
      false,
    );
    expect(
      canChangeEntry({ periodStatus: "SUBMITTED", escalated: false }).ok,
    ).toBe(false);
  });

  it("notifies active CAE and audit managers only", () => {
    expect(
      escalationRecipients(
        [
          { id: "cae", roles: ["CAE"], status: "ACTIVE" },
          { id: "mgr", roles: ["AUDIT_MANAGER", "AUDITOR"], status: "ACTIVE" },
          { id: "gone", roles: ["CAE"], status: "DEACTIVATED" },
          { id: "aud", roles: ["CONCURRENT_AUDITOR"], status: "ACTIVE" },
          { id: "self", roles: ["AUDIT_MANAGER"], status: "ACTIVE" },
        ],
        "self",
      ),
    ).toEqual(["cae", "mgr"]);
  });
});

describe("summarizeEntries", () => {
  it("rolls entries up per branch with exact amount totals", () => {
    const summary = summarizeEntries([
      {
        entityKey: "b1",
        entityLabel: "Kothrud",
        scopeArea: "CASH",
        status: "SATISFACTORY",
        amount: null,
        linkedToRbia: false,
      },
      {
        entityKey: "b1",
        entityLabel: "Kothrud",
        scopeArea: "CASH",
        status: "EXCEPTION",
        amount: 0.1,
        linkedToRbia: true,
      },
      {
        entityKey: "b1",
        entityLabel: "Kothrud",
        scopeArea: "ADVANCES",
        status: "SERIOUS_IRREGULARITY",
        amount: 0.2,
        linkedToRbia: false,
      },
      {
        entityKey: "b2",
        entityLabel: "Aundh",
        scopeArea: "CASH",
        status: "EXCEPTION",
        amount: 1000,
        linkedToRbia: false,
      },
      {
        entityKey: "b3",
        entityLabel: "Baner",
        scopeArea: "CASH",
        status: "SATISFACTORY",
        amount: null,
        linkedToRbia: false,
      },
    ]);
    expect(summary.map((s) => s.entityKey)).toEqual(["b1", "b2", "b3"]);
    const [kothrud] = summary;
    expect(kothrud).toMatchObject({
      checked: 3,
      satisfactory: 1,
      exceptions: 1,
      serious: 1,
      amountInvolved: 0.3,
      linkedToRbia: 1,
    });
    expect(kothrud.byArea).toEqual([
      { scopeArea: "ADVANCES", exceptions: 0, serious: 1 },
      { scopeArea: "CASH", exceptions: 1, serious: 0 },
    ]);
  });

  it("returns nothing for no entries", () => {
    expect(summarizeEntries([])).toEqual([]);
  });
});

describe("persistentExceptions", () => {
  it("finds checkpoints excepted in each of the last N periods", () => {
    const periods = [
      { start: "2026-12-01", exceptionKeys: ["CASH:C1", "ADV:A2"] },
      { start: "2026-10-01", exceptionKeys: ["CASH:C1"] },
      { start: "2026-11-01", exceptionKeys: ["CASH:C1", "ADV:A2"] },
    ];
    expect(persistentExceptions(periods, 2)).toEqual(["ADV:A2", "CASH:C1"]);
    expect(persistentExceptions(periods, 3)).toEqual(["CASH:C1"]);
  });

  it("needs at least N periods", () => {
    expect(
      persistentExceptions([{ start: "2026-12-01", exceptionKeys: ["X"] }], 2),
    ).toEqual([]);
  });
});
