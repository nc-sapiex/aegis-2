import { describe, expect, it } from "vitest";
import {
  addMonthsClamped,
  buildReviewCalendar,
  compositionFlags,
  computeNextReviewDue,
  DEFAULT_BOARD_REVIEW_ITEMS,
  fiscalYearOf,
  isQuorumMet,
  meetingCadence,
  nextPeriod,
  nextVersionLabel,
  periodContaining,
  policyReminderStage,
  policyReviewState,
  reviewStatus,
  summarizeCalendar,
  supersededEffectiveTo,
  versionInEffectOn,
} from "../governance-calendar-engine";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

describe("date helpers", () => {
  it("clamps month arithmetic to the end of a shorter month", () => {
    expect(iso(addMonthsClamped(d("2026-01-31"), 1))).toBe("2026-02-28");
    expect(iso(addMonthsClamped(d("2028-01-31"), 1))).toBe("2028-02-29");
    expect(iso(addMonthsClamped(d("2026-11-15"), 3))).toBe("2027-02-15");
    expect(iso(addMonthsClamped(d("2026-03-31"), -1))).toBe("2026-02-28");
  });

  it("puts January–March in the previous FY", () => {
    expect(fiscalYearOf(d("2026-04-01"))).toBe(2026);
    expect(fiscalYearOf(d("2027-03-31"))).toBe(2026);
  });
});

describe("periodContaining", () => {
  it("uses Indian FY quarters", () => {
    expect(periodContaining("QUARTERLY", d("2026-05-10"))).toMatchObject({
      key: "2026-Q1",
      label: "Q1 FY 2026-27",
    });
    const q4 = periodContaining("QUARTERLY", d("2027-02-01"));
    expect(q4.key).toBe("2026-Q4");
    expect(iso(q4.start)).toBe("2027-01-01");
    expect(iso(q4.end)).toBe("2027-03-31");
  });

  it("splits the FY into H1 Apr–Sep and H2 Oct–Mar", () => {
    const h2 = periodContaining("HALF_YEARLY", d("2026-12-01"));
    expect(h2.key).toBe("2026-H2");
    expect(iso(h2.start)).toBe("2026-10-01");
    expect(iso(h2.end)).toBe("2027-03-31");
  });

  it("covers a whole FY for annual and a calendar month for monthly", () => {
    const fy = periodContaining("ANNUAL", d("2026-08-01"));
    expect([fy.key, iso(fy.start), iso(fy.end)]).toEqual([
      "2026-FY",
      "2026-04-01",
      "2027-03-31",
    ]);
    const m = periodContaining("MONTHLY", d("2026-02-14"));
    expect([m.key, iso(m.end)]).toEqual(["2026-02", "2026-02-28"]);
  });

  it("steps to the following period", () => {
    const q4 = periodContaining("QUARTERLY", d("2027-01-15"));
    expect(nextPeriod("QUARTERLY", q4).key).toBe("2027-Q1");
  });
});

describe("reviewStatus", () => {
  const today = d("2026-08-01");
  it("classifies by completion and distance to the due date", () => {
    expect(reviewStatus(d("2026-07-01"), d("2026-07-20"), today)).toBe(
      "COMPLETED",
    );
    expect(reviewStatus(d("2026-07-31"), null, today)).toBe("OVERDUE");
    expect(reviewStatus(d("2026-08-01"), null, today)).toBe("DUE_SOON");
    expect(reviewStatus(d("2026-08-15"), null, today)).toBe("DUE_SOON");
    expect(reviewStatus(d("2026-08-16"), null, today)).toBe("UPCOMING");
  });
});

describe("buildReviewCalendar", () => {
  const items = [
    {
      id: "npa",
      title: "Asset quality",
      frequency: "QUARTERLY" as const,
      dueDayOffset: 45,
    },
    {
      id: "it",
      title: "IT review",
      frequency: "HALF_YEARLY" as const,
      dueDayOffset: 30,
    },
    {
      id: "off",
      title: "Retired",
      frequency: "MONTHLY" as const,
      dueDayOffset: 0,
      isActive: false,
    },
  ];

  it("lists occurrences due in the window, matched to completions", () => {
    const rows = buildReviewCalendar(
      items,
      [
        {
          reviewItemId: "npa",
          periodKey: "2026-Q1",
          completedAt: d("2026-08-20"),
        },
      ],
      { from: d("2026-04-01"), to: d("2027-03-31"), today: d("2026-11-20") },
    );
    expect(rows.map((r) => `${r.reviewItemId}:${r.periodKey}`)).toEqual([
      "it:2025-H2", // due 30 Apr 2026
      "npa:2025-Q4", // due 15 May 2026
      "npa:2026-Q1", // due 14 Aug 2026
      "it:2026-H1", // due 30 Oct 2026
      "npa:2026-Q2", // due 14 Nov 2026
      "npa:2026-Q3", // due 14 Feb 2027
    ]);
    const q1 = rows[2];
    expect(iso(q1.dueDate)).toBe("2026-08-14");
    expect(q1.status).toBe("COMPLETED");
    expect(q1.completedLate).toBe(true);
    expect(rows[1]).toMatchObject({ status: "OVERDUE" });
    expect(rows[4]).toMatchObject({ status: "OVERDUE", daysOverdue: 6 });
    expect(rows[5].status).toBe("UPCOMING");
    expect(summarizeCalendar(rows)).toEqual({
      COMPLETED: 1,
      OVERDUE: 4,
      DUE_SOON: 0,
      UPCOMING: 1,
    });
  });

  it("skips occurrences due before the item became active", () => {
    const rows = buildReviewCalendar(
      [{ ...items[0], activeFrom: d("2026-08-14") }],
      [],
      { from: d("2026-04-01"), to: d("2026-12-31"), today: d("2026-11-20") },
    );
    expect(rows.map((r) => r.periodKey)).toEqual(["2026-Q1", "2026-Q2"]);
  });

  it("returns nothing for an empty window", () => {
    expect(
      buildReviewCalendar(items, [], {
        from: d("2026-06-01"),
        to: d("2026-06-02"),
        today: d("2026-06-01"),
      }),
    ).toEqual([]);
  });

  it("ships RBI's suggested review list with unique codes", () => {
    const codes = DEFAULT_BOARD_REVIEW_ITEMS.map((i) => i.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toContain("ASSET_QUALITY_NPA");
    expect(
      DEFAULT_BOARD_REVIEW_ITEMS.find((i) => i.code === "IT_CYBER_SECURITY")
        ?.frequency,
    ).toBe("HALF_YEARLY");
  });
});

describe("policy review", () => {
  it("computes the next review date from the cycle", () => {
    expect(iso(computeNextReviewDue(d("2026-02-28"), 12))).toBe("2027-02-28");
    expect(iso(computeNextReviewDue(d("2026-08-31"), 6))).toBe("2027-02-28");
  });

  it("reports review state", () => {
    const today = d("2026-08-01");
    expect(policyReviewState(null, today)).toBe("NOT_SET");
    expect(policyReviewState(d("2026-07-31"), today)).toBe("OVERDUE");
    expect(policyReviewState(d("2026-08-31"), today)).toBe("DUE_SOON");
    expect(policyReviewState(d("2026-09-01"), today)).toBe("CURRENT");
  });

  it("picks the reminder stage", () => {
    const today = d("2026-08-01");
    expect(policyReminderStage(null, today)).toBeNull();
    expect(policyReminderStage(d("2026-09-01"), today)).toBeNull();
    expect(policyReminderStage(d("2026-08-31"), today)).toBe("DUE_30");
    expect(policyReminderStage(d("2026-08-08"), today)).toBe("DUE_7");
    expect(policyReminderStage(d("2026-08-01"), today)).toBe("DUE_7");
    expect(policyReminderStage(d("2026-07-30"), today)).toBe("OVERDUE");
  });

  it("finds the version in force on a date", () => {
    const versions = [
      {
        version: "1.0",
        effectiveFrom: d("2024-04-01"),
        effectiveTo: d("2025-06-30"),
      },
      {
        version: "2.0",
        effectiveFrom: d("2025-07-01"),
        effectiveTo: null,
      },
    ];
    expect(versionInEffectOn(versions, d("2025-06-30"))?.version).toBe("1.0");
    expect(versionInEffectOn(versions, d("2025-07-01"))?.version).toBe("2.0");
    expect(versionInEffectOn(versions, d("2024-01-01"))).toBeNull();
    expect(iso(supersededEffectiveTo(d("2025-07-01")))).toBe("2025-06-30");
  });

  it("labels the next version", () => {
    expect(nextVersionLabel(null)).toBe("1.0");
    expect(nextVersionLabel("1.0")).toBe("2.0");
    expect(nextVersionLabel("v4")).toBe("5.0");
    expect(nextVersionLabel("draft")).toBe("1.0");
  });
});

describe("committees", () => {
  it("pro-rates the meeting cadence over the FY", () => {
    const held = [d("2026-05-10"), d("2026-08-20"), d("2025-12-01")];
    expect(meetingCadence("QUARTERLY", null, held, d("2026-10-15"))).toEqual({
      required: 4,
      requiredToDate: 2,
      held: 2,
      shortfall: 0,
    });
    expect(meetingCadence("MONTHLY", null, held, d("2026-10-15"))).toEqual({
      required: 12,
      requiredToDate: 6,
      held: 2,
      shortfall: 4,
    });
    expect(meetingCadence("AS_REQUIRED", 6, [], d("2027-04-01"))).toEqual({
      required: 6,
      requiredToDate: 0,
      held: 0,
      shortfall: 0,
    });
    expect(meetingCadence(null, null, [], d("2026-10-15")).required).toBe(0);
  });

  it("checks quorum", () => {
    expect(isQuorumMet(3, 3)).toBe(true);
    expect(isQuorumMet(2, 3)).toBe(false);
    expect(isQuorumMet(2, null)).toBeNull();
  });

  it("flags composition gaps", () => {
    expect(
      compositionFlags(
        "ACB",
        [
          { role: "MEMBER", isFinanceExpert: false },
          { role: "INVITEE", isFinanceExpert: true },
        ],
        3,
      ),
    ).toEqual([
      "No chair appointed",
      "No CA or finance expert on the ACB",
      "Fewer members (1) than the quorum (3)",
    ]);
    expect(
      compositionFlags(
        "ACB",
        [
          { role: "CHAIRMAN", isFinanceExpert: false },
          { role: "MEMBER", isFinanceExpert: true },
        ],
        2,
      ),
    ).toEqual([]);
  });
});
