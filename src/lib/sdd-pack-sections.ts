/**
 * Pure mappings from SDD module data to the two board-facing packs:
 * ACB agenda sections (src/lib/governance-agenda.ts) and RBI inspection
 * pack components (src/lib/inspection-pack.ts). The DAL loaders in
 * src/data-access/sdd-pack-providers.ts read the rows; everything here takes
 * values and returns values. No Prisma, no clock: the caller passes `asOf`.
 */
import { formatAmount } from "@/lib/format-amount";
import {
  ageingProfile,
  formatDay,
  humanize,
  section,
  type AgendaFigure,
  type AgendaSection,
} from "@/lib/governance-agenda";
import { daysBetween } from "@/lib/governance-calendar-engine";
import type { PackSection } from "@/lib/inspection-pack";
import { atrStatusLabel, isAtrClosed } from "@/lib/atr-state-machine";
import { sourceLabel } from "@/lib/regulatory-hub";
import { scopeAreaLabel } from "@/lib/concurrent-audit-engine";
import {
  ISSUE_SOURCE_LABELS,
  ISSUE_STATUS_LABELS,
} from "@/lib/issue-state-machine";

const MAX_ROWS = 50;

function ageingFigures(days: number[]): AgendaFigure[] {
  return Object.entries(ageingProfile(days)).map(([label, value]) => ({
    label: `${label} days`,
    value,
  }));
}

// ─── M16 IRAC deviations ────────────────────────────────────────────────────

export const IRAC_DEVIATION_TYPES = [
  "DELAYED_NPA_RECOGNITION",
  "UNDER_CLASSIFICATION",
  "OVER_CLASSIFICATION",
  "PROVISION_SHORTFALL",
] as const;

export interface IracDeviationInput {
  /** The latest completed run, or null before the first run. */
  run: {
    asOnDate: Date;
    completedAt: Date;
    accountCount: number;
  } | null;
  exceptions: {
    branchLabel: string;
    type: string;
    /** Provision shortfall at the run; 0 for classification-only. */
    amount: number;
  }[];
}

interface IracBranchRow {
  branch: string;
  counts: Record<(typeof IRAC_DEVIATION_TYPES)[number], number>;
  total: number;
  shortfall: number;
}

/** Branch-wise deviation counts and shortfall, worst branch first. */
export function iracBranchSummary(
  exceptions: IracDeviationInput["exceptions"],
): IracBranchRow[] {
  const byBranch = new Map<string, IracBranchRow>();
  for (const e of exceptions) {
    let row = byBranch.get(e.branchLabel);
    if (!row) {
      row = {
        branch: e.branchLabel,
        counts: {
          DELAYED_NPA_RECOGNITION: 0,
          UNDER_CLASSIFICATION: 0,
          OVER_CLASSIFICATION: 0,
          PROVISION_SHORTFALL: 0,
        },
        total: 0,
        shortfall: 0,
      };
      byBranch.set(e.branchLabel, row);
    }
    if ((IRAC_DEVIATION_TYPES as readonly string[]).includes(e.type)) {
      row.counts[e.type as (typeof IRAC_DEVIATION_TYPES)[number]] += 1;
    }
    row.total += 1;
    row.shortfall += e.amount;
  }
  return [...byBranch.values()].sort(
    (a, b) =>
      b.shortfall - a.shortfall ||
      b.total - a.total ||
      a.branch.localeCompare(b.branch),
  );
}

export function iracAgendaSection(input: IracDeviationInput): AgendaSection {
  const title = "IRAC deviation summary";
  if (!input.run) {
    return section({
      key: "irac_deviations",
      title,
      source: "IRAC & provisioning engine",
      figures: [],
      columns: [],
      rows: [],
      note: "No IRAC run has been completed yet.",
    });
  }
  const branches = iracBranchSummary(input.exceptions);
  const shortfall = branches.reduce((sum, b) => sum + b.shortfall, 0);
  return section({
    key: "irac_deviations",
    title,
    source: `Latest IRAC run, position as on ${formatDay(input.run.asOnDate)}`,
    figures: [
      { label: "Accounts classified", value: input.run.accountCount },
      { label: "Deviations", value: input.exceptions.length },
      { label: "Branches affected", value: branches.length },
      { label: "Provision shortfall", value: formatAmount(shortfall) },
    ],
    columns: [
      "Branch",
      "Delayed NPA recognition",
      "Under-classified",
      "Over-classified",
      "Provision shortfall",
      "Shortfall amount",
    ],
    rows: branches
      .slice(0, MAX_ROWS)
      .map((b) => [
        b.branch,
        b.counts.DELAYED_NPA_RECOGNITION,
        b.counts.UNDER_CLASSIFICATION,
        b.counts.OVER_CLASSIFICATION,
        b.counts.PROVISION_SHORTFALL,
        formatAmount(b.shortfall),
      ]),
  });
}

export function iracPackSections(input: IracDeviationInput): PackSection[] {
  if (!input.run) {
    return [{ kind: "note", text: "No IRAC run has been completed yet." }];
  }
  const branches = iracBranchSummary(input.exceptions);
  const shortfall = branches.reduce((sum, b) => sum + b.shortfall, 0);
  return [
    {
      kind: "facts",
      title: "Latest IRAC run",
      facts: [
        { label: "Position as on", value: formatDay(input.run.asOnDate) },
        { label: "Run completed", value: formatDay(input.run.completedAt) },
        { label: "Accounts classified", value: String(input.run.accountCount) },
        { label: "Deviations", value: String(input.exceptions.length) },
        { label: "Provision shortfall", value: formatAmount(shortfall) },
      ],
    },
    {
      kind: "table",
      title: "Deviations by branch",
      columns: [
        { key: "branch", header: "Branch" },
        { key: "delayed", header: "Delayed NPA recognition", align: "right" },
        { key: "under", header: "Under-classified", align: "right" },
        { key: "over", header: "Over-classified", align: "right" },
        { key: "provision", header: "Provision shortfall", align: "right" },
        { key: "amount", header: "Shortfall amount", align: "right" },
      ],
      rows: branches.map((b) => ({
        branch: b.branch,
        delayed: b.counts.DELAYED_NPA_RECOGNITION,
        under: b.counts.UNDER_CLASSIFICATION,
        over: b.counts.OVER_CLASSIFICATION,
        provision: b.counts.PROVISION_SHORTFALL,
        amount: formatAmount(b.shortfall),
      })),
      emptyText: "The latest run found no deviations.",
    },
  ];
}

// ─── M19 regulatory observations ────────────────────────────────────────────

export interface RegulatoryParaInput {
  source: string;
  referenceNo: string;
  paraNo: string | null;
  severity: string;
  atrStatus: string;
  dateReceived: Date;
  responseDueDate: Date | null;
  /** Status of the linked internal issue (M12), if the para rides on one. */
  issueStatus: string | null;
}

function paraLabel(p: RegulatoryParaInput): string {
  return p.paraNo ? `${p.referenceNo} / ${p.paraNo}` : p.referenceNo;
}

function isOverdue(p: RegulatoryParaInput, asOf: Date): boolean {
  return (
    !isAtrClosed(p.atrStatus) &&
    p.responseDueDate !== null &&
    daysBetween(p.responseDueDate, asOf) > 0
  );
}

export function regulatoryAgendaSection(
  paras: RegulatoryParaInput[],
  asOf: Date,
): AgendaSection {
  const open = paras
    .filter((p) => !isAtrClosed(p.atrStatus))
    .sort((a, b) => a.dateReceived.getTime() - b.dateReceived.getTime());
  const overdue = open.filter((p) => isOverdue(p, asOf)).length;
  return section({
    key: "regulatory_observations",
    title: "Compliance on RBI inspection and statutory audit observations",
    source: "Regulatory hub: paras not yet accepted by the authority",
    figures: [
      { label: "Paras tracked", value: paras.length },
      { label: "Open", value: open.length },
      { label: "Response overdue", value: overdue },
      ...ageingFigures(open.map((p) => daysBetween(p.dateReceived, asOf))),
    ],
    columns: [
      "Source",
      "Reference / para",
      "Severity",
      "ATR status",
      "Response due",
      "Days open",
    ],
    rows: open
      .slice(0, MAX_ROWS)
      .map((p) => [
        sourceLabel(p.source),
        paraLabel(p),
        humanize(p.severity),
        atrStatusLabel(p.atrStatus),
        formatDay(p.responseDueDate),
        daysBetween(p.dateReceived, asOf),
      ]),
  });
}

export function regulatoryPackSections(
  paras: RegulatoryParaInput[],
  asOf: Date,
): PackSection[] {
  const closed = paras.filter((p) => isAtrClosed(p.atrStatus)).length;
  const overdue = paras.filter((p) => isOverdue(p, asOf)).length;
  const sorted = [...paras].sort(
    (a, b) =>
      a.source.localeCompare(b.source) ||
      a.referenceNo.localeCompare(b.referenceNo) ||
      (a.paraNo ?? "").localeCompare(b.paraNo ?? "", undefined, {
        numeric: true,
      }),
  );
  return [
    {
      kind: "facts",
      title: "Follow-up position",
      facts: [
        { label: "Paras tracked", value: String(paras.length) },
        { label: "Accepted by the authority", value: String(closed) },
        { label: "Open", value: String(paras.length - closed) },
        { label: "Response overdue", value: String(overdue) },
      ],
    },
    {
      kind: "table",
      title: "Para-by-para status",
      columns: [
        { key: "source", header: "Source" },
        { key: "para", header: "Reference / para" },
        { key: "severity", header: "Severity" },
        { key: "atr", header: "ATR status" },
        { key: "received", header: "Received" },
        { key: "due", header: "Response due" },
        { key: "issue", header: "Linked issue" },
      ],
      rows: sorted.map((p) => ({
        source: sourceLabel(p.source),
        para: paraLabel(p),
        severity: humanize(p.severity),
        atr: atrStatusLabel(p.atrStatus),
        received: formatDay(p.dateReceived),
        due: formatDay(p.responseDueDate),
        issue: p.issueStatus ? humanize(p.issueStatus) : "—",
      })),
      emptyText: "No regulatory observations are recorded.",
    },
  ];
}

// ─── M15 concurrent audit ───────────────────────────────────────────────────

export interface ConcurrentEscalationInput {
  escalatedAt: Date;
  entityLabel: string;
  scopeArea: string;
  checkpointCode: string;
  amount: number | null;
  linkedToObservation: boolean;
}

export interface ConcurrentEntryInput {
  scopeArea: string;
  status: "SATISFACTORY" | "EXCEPTION" | "SERIOUS_IRREGULARITY";
  amount: number | null;
}

/** Escalations in the `days` days up to and including `asOf`. */
export function concurrentAgendaSection(
  escalations: ConcurrentEscalationInput[],
  asOf: Date,
  days = 90,
): AgendaSection {
  const recent = escalations
    .filter((e) => {
      const age = daysBetween(e.escalatedAt, asOf);
      return age >= 0 && age < days;
    })
    .sort((a, b) => b.escalatedAt.getTime() - a.escalatedAt.getTime());
  const amount = recent.reduce((sum, e) => sum + (e.amount ?? 0), 0);
  return section({
    key: "concurrent_escalations",
    title: "Concurrent audit escalations",
    source: `Serious irregularities escalated by concurrent auditors, last ${days} days`,
    figures: [
      { label: "Escalations", value: recent.length },
      { label: "Amount involved", value: formatAmount(amount) },
      {
        label: "Linked to an RBIA observation",
        value: recent.filter((e) => e.linkedToObservation).length,
      },
    ],
    columns: ["Escalated", "Branch / function", "Area", "Checkpoint", "Amount"],
    rows: recent
      .slice(0, MAX_ROWS)
      .map((e) => [
        formatDay(e.escalatedAt),
        e.entityLabel,
        scopeAreaLabel(e.scopeArea),
        e.checkpointCode,
        e.amount === null ? "—" : formatAmount(e.amount),
      ]),
  });
}

export function concurrentPackSections(
  entries: ConcurrentEntryInput[],
  escalations: ConcurrentEscalationInput[],
): PackSection[] {
  const byArea = new Map<
    string,
    { checked: number; exceptions: number; serious: number; amount: number }
  >();
  for (const e of entries) {
    const row = byArea.get(e.scopeArea) ?? {
      checked: 0,
      exceptions: 0,
      serious: 0,
      amount: 0,
    };
    row.checked += 1;
    if (e.status === "EXCEPTION") row.exceptions += 1;
    if (e.status === "SERIOUS_IRREGULARITY") row.serious += 1;
    if (e.status !== "SATISFACTORY") row.amount += e.amount ?? 0;
    byArea.set(e.scopeArea, row);
  }
  const areas = [...byArea.entries()].sort(([a], [b]) => a.localeCompare(b));
  const sortedEsc = [...escalations].sort(
    (a, b) => b.escalatedAt.getTime() - a.escalatedAt.getTime(),
  );
  return [
    {
      kind: "facts",
      title: "Concurrent audit in the year",
      facts: [
        { label: "Checkpoints recorded", value: String(entries.length) },
        {
          label: "Exceptions",
          value: String(entries.filter((e) => e.status === "EXCEPTION").length),
        },
        {
          label: "Serious irregularities",
          value: String(
            entries.filter((e) => e.status === "SERIOUS_IRREGULARITY").length,
          ),
        },
        { label: "Escalations", value: String(escalations.length) },
      ],
    },
    {
      kind: "table",
      title: "Findings by scope area",
      columns: [
        { key: "area", header: "Scope area" },
        { key: "checked", header: "Checked", align: "right" },
        { key: "exceptions", header: "Exceptions", align: "right" },
        { key: "serious", header: "Serious", align: "right" },
        { key: "amount", header: "Amount involved", align: "right" },
      ],
      rows: areas.map(([area, r]) => ({
        area: scopeAreaLabel(area),
        checked: r.checked,
        exceptions: r.exceptions,
        serious: r.serious,
        amount: formatAmount(r.amount),
      })),
      emptyText: "No concurrent audit checkpoints were recorded in the year.",
    },
    {
      kind: "table",
      title: "Serious irregularities escalated",
      columns: [
        { key: "date", header: "Escalated" },
        { key: "entity", header: "Branch / function" },
        { key: "area", header: "Area" },
        { key: "checkpoint", header: "Checkpoint" },
        { key: "amount", header: "Amount", align: "right" },
        { key: "linked", header: "Linked to RBIA" },
      ],
      rows: sortedEsc.map((e) => ({
        date: formatDay(e.escalatedAt),
        entity: e.entityLabel,
        area: scopeAreaLabel(e.scopeArea),
        checkpoint: e.checkpointCode,
        amount: e.amount === null ? "—" : formatAmount(e.amount),
        linked: e.linkedToObservation ? "Yes" : "No",
      })),
      emptyText: "No escalations in the year.",
    },
  ];
}

// ─── M12 issues: serious & long-pending findings ────────────────────────────

export const LONG_PENDING_DAYS = 90;
const ISSUE_TERMINAL = new Set(["CLOSED", "ACCEPTED_RISK"]);

export interface SeriousIssueInput {
  issueCode: string | null;
  title: string;
  source: string;
  severity: string;
  status: string;
  createdAt: Date;
  dueDate: Date | null;
  ownerName: string | null;
}

/**
 * Component 2 from the issues register: open Critical/High issues raised more
 * than LONG_PENDING_DAYS before `asOf`, oldest first.
 */
export function seriousIssuePackSections(
  issues: SeriousIssueInput[],
  asOf: Date,
): PackSection[] {
  const pending = issues
    .filter(
      (i) =>
        (i.severity === "CRITICAL" || i.severity === "HIGH") &&
        !ISSUE_TERMINAL.has(i.status) &&
        daysBetween(i.createdAt, asOf) > LONG_PENDING_DAYS,
    )
    .sort(
      (a, b) =>
        (a.severity === "CRITICAL" ? 0 : 1) -
          (b.severity === "CRITICAL" ? 0 : 1) ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
  const critical = pending.filter((i) => i.severity === "CRITICAL").length;
  return [
    {
      kind: "note",
      text: `Open critical and high issues raised more than ${LONG_PENDING_DAYS} days before ${formatDay(asOf)}, from the issues register (all sources).`,
    },
    {
      kind: "facts",
      title: "Summary",
      facts: [
        { label: "Long-pending serious issues", value: String(pending.length) },
        { label: "Critical", value: String(critical) },
        { label: "High", value: String(pending.length - critical) },
      ],
    },
    {
      kind: "table",
      title: "Issues with ageing, owner and remediation status",
      columns: [
        { key: "code", header: "Issue" },
        { key: "title", header: "Title" },
        { key: "source", header: "Source" },
        { key: "severity", header: "Severity" },
        { key: "status", header: "Status" },
        { key: "owner", header: "Owner" },
        { key: "due", header: "Due" },
        { key: "days", header: "Days open", align: "right" },
      ],
      rows: pending.map((i) => ({
        code: i.issueCode ?? "—",
        title: i.title,
        source:
          (ISSUE_SOURCE_LABELS as Record<string, string>)[i.source] ??
          humanize(i.source),
        severity: humanize(i.severity),
        status:
          (ISSUE_STATUS_LABELS as Record<string, string>)[i.status] ??
          humanize(i.status),
        owner: i.ownerName ?? "Unassigned",
        due: formatDay(i.dueDate),
        days: daysBetween(i.createdAt, asOf),
      })),
      emptyText: "No serious issue has been open longer than 90 days.",
    },
  ];
}

// ─── M10 continuous auditing: open high-severity data exceptions ────────────

const OPEN_EXCEPTION_STATUSES = new Set(["OPEN", "UNDER_REVIEW", "ESCALATED"]);

export interface DataExceptionInput {
  ruleCode: string;
  ruleName: string;
  severity: string;
  status: string;
  branchLabel: string;
  summary: string;
  detectedAt: Date;
}

/** Open Critical/High exceptions from the rule engine, Critical then oldest. */
export function dataExceptionAgendaSection(
  exceptions: DataExceptionInput[],
  asOf: Date,
): AgendaSection {
  const open = exceptions
    .filter(
      (e) =>
        (e.severity === "CRITICAL" || e.severity === "HIGH") &&
        OPEN_EXCEPTION_STATUSES.has(e.status),
    )
    .sort(
      (a, b) =>
        (a.severity === "CRITICAL" ? 0 : 1) -
          (b.severity === "CRITICAL" ? 0 : 1) ||
        a.detectedAt.getTime() - b.detectedAt.getTime(),
    );
  return section({
    key: "data_exceptions",
    title: "Open high-severity data exceptions",
    source:
      "Continuous auditing rule runs: Critical and High exceptions not closed or explained",
    figures: [
      { label: "Open", value: open.length },
      {
        label: "Critical",
        value: open.filter((e) => e.severity === "CRITICAL").length,
      },
      {
        label: "Escalated",
        value: open.filter((e) => e.status === "ESCALATED").length,
      },
      ...ageingFigures(open.map((e) => daysBetween(e.detectedAt, asOf))),
    ],
    columns: [
      "Detected",
      "Rule",
      "Branch",
      "Severity",
      "Status",
      "Exception",
      "Days",
    ],
    rows: open
      .slice(0, MAX_ROWS)
      .map((e) => [
        formatDay(e.detectedAt),
        `${e.ruleCode} · ${e.ruleName}`,
        e.branchLabel,
        humanize(e.severity),
        humanize(e.status),
        e.summary,
        daysBetween(e.detectedAt, asOf),
      ]),
  });
}
