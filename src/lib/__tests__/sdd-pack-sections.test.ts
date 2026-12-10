import { describe, it, expect } from "vitest";
import {
  concurrentAgendaSection,
  concurrentPackSections,
  dataExceptionAgendaSection,
  iracAgendaSection,
  iracBranchSummary,
  iracPackSections,
  regulatoryAgendaSection,
  regulatoryPackSections,
  seriousIssuePackSections,
  type ConcurrentEscalationInput,
  type RegulatoryParaInput,
} from "../sdd-pack-sections";

const day = (iso: string) => new Date(`${iso}T06:00:00Z`);
const AS_OF = day("2026-12-09");

describe("IRAC deviations", () => {
  const input = {
    run: {
      asOnDate: day("2026-09-30"),
      completedAt: day("2026-10-05"),
      accountCount: 1200,
    },
    exceptions: [
      {
        branchLabel: "BR01 · Kothrud",
        type: "UNDER_CLASSIFICATION",
        amount: 0,
      },
      {
        branchLabel: "BR01 · Kothrud",
        type: "PROVISION_SHORTFALL",
        amount: 50000,
      },
      {
        branchLabel: "BR02 · Aundh",
        type: "DELAYED_NPA_RECOGNITION",
        amount: 0,
      },
      { branchLabel: "BR02 · Aundh", type: "OVER_CLASSIFICATION", amount: 0 },
      {
        branchLabel: "BR02 · Aundh",
        type: "PROVISION_SHORTFALL",
        amount: 10000,
      },
    ],
  };

  it("summarises by branch, largest shortfall first", () => {
    const rows = iracBranchSummary(input.exceptions);
    expect(rows.map((r) => r.branch)).toEqual([
      "BR01 · Kothrud",
      "BR02 · Aundh",
    ]);
    expect(rows[0]).toMatchObject({ total: 2, shortfall: 50000 });
    expect(rows[1].counts).toEqual({
      DELAYED_NPA_RECOGNITION: 1,
      UNDER_CLASSIFICATION: 0,
      OVER_CLASSIFICATION: 1,
      PROVISION_SHORTFALL: 1,
    });
  });

  it("maps to a ready agenda section with the run date and totals", () => {
    const s = iracAgendaSection(input);
    expect(s.key).toBe("irac_deviations");
    expect(s.status).toBe("ready");
    expect(s.source).toContain("30 Sep 2026");
    expect(s.figures).toContainEqual({ label: "Deviations", value: 5 });
    expect(s.figures).toContainEqual({ label: "Branches affected", value: 2 });
    expect(s.rows[0][0]).toBe("BR01 · Kothrud");
    expect(s.rows[0]).toHaveLength(s.columns.length);
  });

  it("says so when no run exists", () => {
    const s = iracAgendaSection({ run: null, exceptions: [] });
    expect(s.status).toBe("empty");
    expect(s.note).toMatch(/No IRAC run/);
    expect(iracPackSections({ run: null, exceptions: [] })).toEqual([
      { kind: "note", text: "No IRAC run has been completed yet." },
    ]);
  });

  it("maps to inspection-pack facts and a branch table", () => {
    const [facts, table] = iracPackSections(input);
    expect(facts).toMatchObject({ kind: "facts" });
    if (facts.kind !== "facts" || table.kind !== "table") throw new Error();
    expect(facts.facts).toContainEqual({
      label: "Accounts classified",
      value: "1200",
    });
    expect(table.rows).toHaveLength(2);
    expect(Object.keys(table.rows[0]).sort()).toEqual(
      table.columns.map((c) => c.key).sort(),
    );
  });
});

describe("regulatory observations", () => {
  const para = (over: Partial<RegulatoryParaInput>): RegulatoryParaInput => ({
    source: "RBI_INSPECTION",
    referenceNo: "RBI/2026/01",
    paraNo: "1",
    severity: "HIGH",
    atrStatus: "DRAFT",
    dateReceived: day("2026-10-01"),
    responseDueDate: day("2026-11-30"),
    issueStatus: null,
    ...over,
  });
  const paras = [
    para({ paraNo: "1" }),
    para({ paraNo: "2", atrStatus: "ACCEPTED" }),
    para({
      paraNo: "3",
      atrStatus: "SUBMITTED",
      responseDueDate: day("2027-01-15"),
      issueStatus: "IN_PROGRESS",
    }),
  ];

  it("lists only open paras on the agenda and counts the overdue", () => {
    const s = regulatoryAgendaSection(paras, AS_OF);
    expect(s.key).toBe("regulatory_observations");
    expect(s.figures).toContainEqual({ label: "Paras tracked", value: 3 });
    expect(s.figures).toContainEqual({ label: "Open", value: 2 });
    expect(s.figures).toContainEqual({ label: "Response overdue", value: 1 });
    expect(s.rows.map((r) => r[1])).toEqual([
      "RBI/2026/01 / 1",
      "RBI/2026/01 / 3",
    ]);
    expect(s.rows[0][5]).toBe(69);
  });

  it("is empty, not failed, with nothing open", () => {
    const s = regulatoryAgendaSection([para({ atrStatus: "ACCEPTED" })], AS_OF);
    expect(s.status).toBe("empty");
  });

  it("gives the inspection pack every para with its linked issue", () => {
    const [facts, table] = regulatoryPackSections(paras, AS_OF);
    if (facts.kind !== "facts" || table.kind !== "table") throw new Error();
    expect(facts.facts).toContainEqual({
      label: "Accepted by the authority",
      value: "1",
    });
    expect(table.rows).toHaveLength(3);
    expect(table.rows[2]).toMatchObject({
      para: "RBI/2026/01 / 3",
      issue: "In progress",
    });
    expect(table.rows[0].issue).toBe("—");
  });
});

describe("concurrent audit", () => {
  const esc = (
    over: Partial<ConcurrentEscalationInput>,
  ): ConcurrentEscalationInput => ({
    escalatedAt: day("2026-12-01"),
    entityLabel: "BR012 · Wanowrie Branch",
    scopeArea: "CASH",
    checkpointCode: "CSH-02",
    amount: 250000,
    linkedToObservation: false,
    ...over,
  });

  it("keeps the last 90 days on the agenda, newest first", () => {
    const s = concurrentAgendaSection(
      [
        esc({}),
        esc({
          escalatedAt: day("2026-11-20"),
          amount: null,
          linkedToObservation: true,
        }),
        esc({ escalatedAt: day("2026-06-01") }),
      ],
      AS_OF,
    );
    expect(s.key).toBe("concurrent_escalations");
    expect(s.rows).toHaveLength(2);
    expect(s.rows[0][0]).toBe("1 Dec 2026");
    expect(s.rows[1][4]).toBe("—");
    expect(s.figures).toContainEqual({ label: "Escalations", value: 2 });
    expect(s.figures).toContainEqual({
      label: "Linked to an RBIA observation",
      value: 1,
    });
  });

  it("summarises the year's checkpoints by area for the inspection pack", () => {
    const sections = concurrentPackSections(
      [
        { scopeArea: "CASH", status: "SATISFACTORY", amount: null },
        { scopeArea: "CASH", status: "SERIOUS_IRREGULARITY", amount: 250000 },
        { scopeArea: "ADVANCES", status: "EXCEPTION", amount: 1000 },
      ],
      [esc({})],
    );
    const [facts, areas, escalations] = sections;
    if (
      facts.kind !== "facts" ||
      areas.kind !== "table" ||
      escalations.kind !== "table"
    )
      throw new Error();
    expect(facts.facts).toContainEqual({
      label: "Serious irregularities",
      value: "1",
    });
    expect(areas.rows).toHaveLength(2);
    expect(areas.rows.find((r) => r.checked === 2)).toMatchObject({
      exceptions: 0,
      serious: 1,
    });
    expect(escalations.rows[0]).toMatchObject({
      checkpoint: "CSH-02",
      linked: "No",
    });
  });
});

describe("serious issues (inspection component 2)", () => {
  const issue = (
    over: Partial<Parameters<typeof seriousIssuePackSections>[0][number]>,
  ) => ({
    issueCode: "ISS-2026-001",
    title: "Cash retention limit breached",
    source: "INTERNAL_AUDIT",
    severity: "HIGH",
    status: "IN_PROGRESS",
    createdAt: day("2026-06-01"),
    dueDate: day("2026-08-31"),
    ownerName: "Branch Manager",
    ...over,
  });

  it("keeps open Critical/High issues older than 90 days, Critical first", () => {
    const [, facts, table] = seriousIssuePackSections(
      [
        issue({}),
        issue({
          issueCode: "ISS-2026-002",
          severity: "CRITICAL",
          createdAt: day("2026-07-01"),
        }),
        issue({ issueCode: "ISS-2026-003", createdAt: day("2026-11-01") }),
        issue({ issueCode: "ISS-2026-004", status: "CLOSED" }),
        issue({ issueCode: "ISS-2026-005", severity: "MEDIUM" }),
      ],
      AS_OF,
    );
    if (facts.kind !== "facts" || table.kind !== "table") throw new Error();
    expect(facts.facts).toContainEqual({
      label: "Long-pending serious issues",
      value: "2",
    });
    expect(table.rows.map((r) => r.code)).toEqual([
      "ISS-2026-002",
      "ISS-2026-001",
    ]);
    expect(table.rows[1]).toMatchObject({ owner: "Branch Manager", days: 191 });
  });
});

describe("continuous-auditing data exceptions (ACB agenda)", () => {
  const exc = (
    over: Partial<Parameters<typeof dataExceptionAgendaSection>[0][number]>,
  ) => ({
    ruleCode: "NPA-01",
    ruleName: "Delayed NPA marking",
    severity: "HIGH",
    status: "OPEN",
    branchLabel: "B001",
    summary: "Loan L001 overdue 120 days, still Standard",
    detectedAt: day("2026-11-09"),
    ...over,
  });

  it("lists open Critical/High exceptions, Critical first", () => {
    const s = dataExceptionAgendaSection(
      [
        exc({}),
        exc({
          ruleCode: "NPA-02",
          severity: "CRITICAL",
          status: "ESCALATED",
          detectedAt: day("2026-12-01"),
        }),
        exc({ ruleCode: "NPA-03", status: "CLOSED" }),
        exc({ ruleCode: "NPA-04", status: "EXPLAINED" }),
        exc({ ruleCode: "NPA-05", severity: "MEDIUM" }),
      ],
      AS_OF,
    );
    expect(s.key).toBe("data_exceptions");
    expect(s.status).toBe("ready");
    expect(s.figures).toContainEqual({ label: "Open", value: 2 });
    expect(s.figures).toContainEqual({ label: "Escalated", value: 1 });
    expect(s.rows.map((r) => String(r[1]).split(" · ")[0])).toEqual([
      "NPA-02",
      "NPA-01",
    ]);
    expect(s.rows[1][6]).toBe(30);
    expect(s.rows[0]).toHaveLength(s.columns.length);
  });

  it("is empty when nothing high-severity is open", () => {
    expect(
      dataExceptionAgendaSection([exc({ status: "CLOSED" })], AS_OF).status,
    ).toBe("empty");
  });
});
