import { describe, it, expect } from "vitest";
import {
  ageingBand,
  calendarDaysBetween,
  computeAgeing,
  planEscalation,
  summarizeAgeing,
  targetEscalationLevel,
} from "../regulatory-ageing-engine";

const ASOF = new Date("2026-12-09T10:00:00Z");

function daysAgo(n: number): Date {
  const d = new Date(Date.UTC(2026, 11, 9));
  d.setUTCDate(d.getUTCDate() - n);
  return d;
}

describe("ageingBand", () => {
  it.each([
    [0, "0-30"],
    [30, "0-30"],
    [31, "31-90"],
    [90, "31-90"],
    [91, "91-180"],
    [180, "91-180"],
    [181, "180+"],
    [900, "180+"],
  ])("%i days → %s", (days, band) => {
    expect(ageingBand(days)).toBe(band);
  });
});

describe("calendarDaysBetween", () => {
  it("counts calendar days regardless of time of day", () => {
    expect(
      calendarDaysBetween(
        new Date("2026-12-08T23:59:00Z"),
        new Date("2026-12-09T00:01:00Z"),
      ),
    ).toBe(1);
    expect(
      calendarDaysBetween(new Date("2026-12-09"), new Date("2026-12-01")),
    ).toBe(-8);
  });
});

describe("computeAgeing", () => {
  it("ages an open para from the date received", () => {
    const a = computeAgeing(
      { dateReceived: daysAgo(45), responseDueDate: null, atrStatus: "DRAFT" },
      ASOF,
    );
    expect(a).toMatchObject({
      ageDays: 45,
      band: "31-90",
      isOpen: true,
      overdue: false,
    });
  });

  it("flags an overdue ATR and counts days past due", () => {
    const a = computeAgeing(
      {
        dateReceived: daysAgo(40),
        responseDueDate: daysAgo(10),
        atrStatus: "UNDER_REVIEW",
      },
      ASOF,
    );
    expect(a.overdue).toBe(true);
    expect(a.daysOverdue).toBe(10);
    expect(a.daysToDue).toBeNull();
  });

  it("is not overdue once the ATR is submitted", () => {
    const a = computeAgeing(
      {
        dateReceived: daysAgo(40),
        responseDueDate: daysAgo(10),
        atrStatus: "SUBMITTED",
      },
      ASOF,
    );
    expect(a.overdue).toBe(false);
    expect(a.isOpen).toBe(true);
  });

  it("freezes age at acceptance", () => {
    const a = computeAgeing(
      {
        dateReceived: daysAgo(200),
        responseDueDate: null,
        atrStatus: "ACCEPTED",
        acceptedAt: daysAgo(150),
      },
      ASOF,
    );
    expect(a).toMatchObject({ ageDays: 50, isOpen: false });
  });

  it("reports days to due when the due date is ahead", () => {
    const due = new Date(Date.UTC(2026, 11, 14));
    const a = computeAgeing(
      { dateReceived: daysAgo(5), responseDueDate: due, atrStatus: "DRAFT" },
      ASOF,
    );
    expect(a.daysToDue).toBe(5);
  });

  it("never reports a negative age for a future received date", () => {
    const a = computeAgeing(
      {
        dateReceived: new Date("2026-12-20"),
        responseDueDate: null,
        atrStatus: "DRAFT",
      },
      ASOF,
    );
    expect(a.ageDays).toBe(0);
  });
});

describe("summarizeAgeing", () => {
  it("builds the open-item matrix by source and band", () => {
    const s = summarizeAgeing(
      [
        {
          source: "RBI_INSPECTION",
          dateReceived: daysAgo(10),
          responseDueDate: null,
          atrStatus: "DRAFT",
        },
        {
          source: "RBI_INSPECTION",
          dateReceived: daysAgo(200),
          responseDueDate: daysAgo(150),
          atrStatus: "REOPENED",
        },
        {
          source: "STATUTORY_AUDIT",
          dateReceived: daysAgo(100),
          responseDueDate: null,
          atrStatus: "SUBMITTED",
        },
        {
          source: "INTERNAL_AUDIT",
          dateReceived: daysAgo(100),
          responseDueDate: null,
          atrStatus: "ACCEPTED",
          acceptedAt: daysAgo(20),
        },
      ],
      ASOF,
    );
    expect(s.totalOpen).toBe(3);
    expect(s.closed).toBe(1);
    expect(s.overdue).toBe(1);
    expect(s.awaitingAuthority).toBe(1);
    expect(s.byBand).toEqual({ "0-30": 1, "31-90": 0, "91-180": 1, "180+": 1 });
    expect(s.bySource.RBI_INSPECTION).toEqual({
      "0-30": 1,
      "31-90": 0,
      "91-180": 0,
      "180+": 1,
    });
    expect(s.bySource.INTERNAL_AUDIT).toBeUndefined();
  });
});

describe("escalation triggers", () => {
  const base = {
    responseDueDate: null,
    atrStatus: "DRAFT",
    escalationLevel: 0,
  };

  it("no escalation for a fresh para with no due date", () => {
    expect(
      planEscalation({ ...base, dateReceived: daysAgo(5) }, ASOF),
    ).toBeNull();
  });

  it("L1 to owners when the ATR is due within 7 days", () => {
    const plan = planEscalation(
      {
        ...base,
        dateReceived: daysAgo(5),
        responseDueDate: new Date(Date.UTC(2026, 11, 12)),
      },
      ASOF,
    );
    expect(plan).toEqual({
      level: 1,
      notify: ["OWNERS"],
      reason: "ATR due in 3 days",
    });
  });

  it("L1 for a para aged 31–90 days", () => {
    expect(
      planEscalation({ ...base, dateReceived: daysAgo(31) }, ASOF)?.level,
    ).toBe(1);
  });

  it("L2 to owners and CAE when overdue", () => {
    const plan = planEscalation(
      { ...base, dateReceived: daysAgo(20), responseDueDate: daysAgo(1) },
      ASOF,
    );
    expect(plan).toEqual({
      level: 2,
      notify: ["OWNERS", "CAE"],
      reason: "ATR overdue by 1 day",
    });
  });

  it("L2 for a para aged 91–180 days", () => {
    expect(
      planEscalation({ ...base, dateReceived: daysAgo(120) }, ASOF)?.level,
    ).toBe(2);
  });

  it("L3 to the board beyond 180 days", () => {
    const plan = planEscalation({ ...base, dateReceived: daysAgo(181) }, ASOF);
    expect(plan?.level).toBe(3);
    expect(plan?.notify).toEqual(["OWNERS", "CAE", "BOARD"]);
  });

  it("does not repeat a level already notified", () => {
    expect(
      planEscalation(
        { ...base, dateReceived: daysAgo(120), escalationLevel: 2 },
        ASOF,
      ),
    ).toBeNull();
    expect(
      planEscalation(
        { ...base, dateReceived: daysAgo(200), escalationLevel: 2 },
        ASOF,
      )?.level,
    ).toBe(3);
  });

  it("does not escalate once the ATR is with the authority or accepted", () => {
    for (const atrStatus of ["SUBMITTED", "ACCEPTED"]) {
      expect(
        targetEscalationLevel(
          {
            dateReceived: daysAgo(400),
            responseDueDate: daysAgo(300),
            atrStatus,
          },
          ASOF,
        ).level,
      ).toBe(0);
    }
  });
});
