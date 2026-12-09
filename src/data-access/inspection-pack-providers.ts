import "server-only";

import { prismaForTenant } from "./prisma";
import {
  registerInspectionComponentProvider,
  type InspectionPackContext,
} from "./inspection-pack-registry";
import { getHousekeepingSummary } from "./housekeeping";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { formatAmount } from "@/lib/format-amount";
import { formatDate } from "@/lib/utils";
import {
  getMetricDefinition,
  monthPeriodLabel,
  type EvaluatedReading,
  type HousekeepingMetricType,
} from "@/lib/housekeeping-engine";
import type { PackCell, PackSection } from "@/lib/inspection-pack";

/**
 * Inspection pack providers for data the core app already holds:
 * component 1 (annual plan, coverage, RBIA ratings), component 2 (serious
 * and long-pending findings from audit observations, with compliance
 * status) and component 7 (housekeeping health).
 *
 * Each loader takes tenantId from the pack context, which the route fills
 * from the session.
 */

function assertTenant(rows: readonly { tenantId: string }[], tenantId: string) {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));
}

function words(value: string | null | undefined): string {
  if (!value) return "—";
  return value
    .toLowerCase()
    .split("_")
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

// ─── 1. Annual Internal Audit Plan Summary ─────────────────────────────────

export async function loadAnnualPlanSections(
  tenantId: string,
  ctx: InspectionPackContext,
): Promise<PackSection[]> {
  const db = prismaForTenant(tenantId);
  const [annualPlans, engagements, branches, scores] = await Promise.all([
    db.annualAuditPlan.findMany({
      where: { tenantId, fiscalYear: ctx.fiscalYear },
      select: {
        tenantId: true,
        version: true,
        status: true,
        approvedAt: true,
        boardApprovedAt: true,
        boardResolutionRef: true,
      },
      orderBy: { version: "desc" },
    }),
    db.auditEngagement.findMany({
      where: { tenantId, auditPlan: { tenantId, year: ctx.fiscalYear } },
      select: {
        tenantId: true,
        branchId: true,
        auditType: true,
        status: true,
        scheduledStartDate: true,
        completionDate: true,
        closureRemarks: true,
        metadata: true,
        branch: { select: { code: true, name: true } },
      },
    }),
    db.branch.findMany({
      where: { tenantId },
      select: { id: true, tenantId: true, code: true, name: true },
      orderBy: { code: "asc" },
    }),
    db.branchRbiaScore.findMany({
      where: { tenantId, frozenAt: { not: null, lte: ctx.asOf } },
      select: {
        tenantId: true,
        branchId: true,
        compositeScore: true,
        ratingBand: true,
        frozenAt: true,
      },
      orderBy: { frozenAt: "desc" },
    }),
  ]);
  assertTenant(annualPlans, tenantId);
  assertTenant(engagements, tenantId);
  assertTenant(branches, tenantId);
  assertTenant(scores, tenantId);

  const sections: PackSection[] = [];
  const current = annualPlans[0];
  sections.push({
    kind: "facts",
    title: "Plan approval",
    facts: current
      ? [
          { label: "Plan version", value: String(current.version) },
          { label: "Status", value: words(current.status) },
          {
            label: "Approved by HIA",
            value: current.approvedAt ? formatDate(current.approvedAt) : "—",
          },
          {
            label: "Board approval",
            value: current.boardApprovedAt
              ? `${formatDate(current.boardApprovedAt)}${current.boardResolutionRef ? ` (resolution ${current.boardResolutionRef})` : ""}`
              : "Not recorded",
          },
        ]
      : [
          {
            label: "Annual plan",
            value: "No annual plan recorded for this fiscal year.",
          },
        ],
  });

  // Planned vs completed by audit type. Cancelled engagements count as
  // planned and as deviations.
  const byType = new Map<
    string,
    {
      planned: number;
      completed: number;
      inProgress: number;
      cancelled: number;
    }
  >();
  for (const e of engagements) {
    const type = e.auditType ?? "RBIA";
    const t = byType.get(type) ?? {
      planned: 0,
      completed: 0,
      inProgress: 0,
      cancelled: 0,
    };
    t.planned++;
    if (e.status === "COMPLETED") t.completed++;
    else if (e.status === "CANCELLED") t.cancelled++;
    else if (e.status !== "PLANNED") t.inProgress++;
    byType.set(type, t);
  }
  sections.push({
    kind: "table",
    title: "Planned vs completed audits by type",
    columns: [
      { key: "type", header: "Audit type" },
      { key: "planned", header: "Planned", align: "right" },
      { key: "completed", header: "Completed", align: "right" },
      { key: "inProgress", header: "In progress", align: "right" },
      { key: "cancelled", header: "Cancelled", align: "right" },
      { key: "completion", header: "Completion", align: "right" },
    ],
    rows: [...byType.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([type, t]) => ({
        type,
        ...t,
        completion:
          t.planned > 0
            ? `${Math.round((t.completed / t.planned) * 100)}%`
            : "—",
      })),
    emptyText: "No engagements are planned for this fiscal year.",
  });

  // Deviations: engagements past their scheduled start and not completed.
  const deviations = engagements
    .filter(
      (e) =>
        e.status === "CANCELLED" ||
        (e.status !== "COMPLETED" &&
          e.scheduledStartDate !== null &&
          e.scheduledStartDate < ctx.asOf),
    )
    .sort(
      (a, b) =>
        (a.scheduledStartDate?.getTime() ?? 0) -
        (b.scheduledStartDate?.getTime() ?? 0),
    );
  sections.push({
    kind: "table",
    title: "Deviations from plan",
    columns: [
      { key: "branch", header: "Branch" },
      { key: "type", header: "Audit type" },
      { key: "scheduled", header: "Scheduled start" },
      { key: "status", header: "Status" },
      { key: "explanation", header: "Explanation" },
    ],
    rows: deviations.map((e) => ({
      branch: e.branch ? `${e.branch.code} ${e.branch.name}` : "Head office",
      type: e.auditType ?? "RBIA",
      scheduled: e.scheduledStartDate ? formatDate(e.scheduledStartDate) : "—",
      status: words(e.status),
      explanation: deviationExplanation(e.metadata, e.closureRemarks),
    })),
    emptyText: "No deviations: every engagement due so far is complete.",
  });

  // Coverage and latest RBIA rating per branch.
  const completedBranches = new Set(
    engagements
      .filter((e) => e.status === "COMPLETED" && e.branchId)
      .map((e) => e.branchId as string),
  );
  const latestScore = new Map<string, (typeof scores)[number]>();
  for (const s of scores)
    if (!latestScore.has(s.branchId)) latestScore.set(s.branchId, s);
  sections.push({
    kind: "facts",
    title: "Branch coverage",
    facts: [
      { label: "Branches", value: String(branches.length) },
      {
        label: "Audited this fiscal year",
        value: `${completedBranches.size}${branches.length ? ` (${Math.round((completedBranches.size / branches.length) * 100)}%)` : ""}`,
      },
      {
        label: "Branches with a frozen RBIA rating",
        value: String(latestScore.size),
      },
    ],
  });
  sections.push({
    kind: "table",
    title: "Latest RBIA rating by branch",
    columns: [
      { key: "branch", header: "Branch" },
      { key: "rating", header: "Rating" },
      { key: "score", header: "Composite score", align: "right" },
      { key: "frozen", header: "Frozen on" },
      { key: "auditedThisYear", header: "Audited this FY" },
    ],
    rows: branches.map((b) => {
      const s = latestScore.get(b.id);
      return {
        branch: `${b.code} ${b.name}`,
        rating: s ? words(s.ratingBand) : "Not rated",
        score: s ? Number(s.compositeScore).toFixed(2) : null,
        frozen: s?.frozenAt ? formatDate(s.frozenAt) : "—",
        auditedThisYear: completedBranches.has(b.id) ? "Yes" : "No",
      };
    }),
    emptyText: "No branches recorded.",
  });
  return sections;
}

function deviationExplanation(metadata: unknown, closure: string | null) {
  if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
    const m = metadata as Record<string, unknown>;
    for (const key of [
      "deviationReason",
      "rescheduleReason",
      "justification",
    ]) {
      if (typeof m[key] === "string" && m[key]) return m[key] as string;
    }
  }
  return closure ?? "No explanation recorded";
}

// ─── 2. Serious & Long-Pending Findings ────────────────────────────────────

const LONG_PENDING_DAYS = 90;

export async function loadSeriousFindingSections(
  tenantId: string,
  ctx: InspectionPackContext,
): Promise<PackSection[]> {
  const db = prismaForTenant(tenantId);
  const cutoff = new Date(ctx.asOf.getTime() - LONG_PENDING_DAYS * DAY_MS);
  const [findings, compliance] = await Promise.all([
    db.observation.findMany({
      where: {
        tenantId,
        severity: { in: ["CRITICAL", "HIGH"] },
        status: { notIn: ["CLOSED", "DRAFT"] },
        createdAt: { lte: cutoff },
      },
      select: {
        tenantId: true,
        title: true,
        severity: true,
        status: true,
        createdAt: true,
        dueDate: true,
        amountInvolved: true,
        branch: { select: { code: true, name: true } },
        assignedTo: { select: { name: true } },
        complianceItem: { select: { status: true } },
      },
      orderBy: [{ severity: "desc" }, { createdAt: "asc" }],
      take: 500,
    }),
    db.complianceItem.groupBy({
      by: ["status"],
      where: { tenantId, status: { notIn: ["CLOSED"] } },
      _count: { _all: true },
    }),
  ]);
  assertTenant(findings, tenantId);

  const critical = findings.filter((f) => f.severity === "CRITICAL").length;
  const sections: PackSection[] = [
    {
      kind: "note",
      text: `Open critical and high findings raised more than ${LONG_PENDING_DAYS} days before ${formatDate(ctx.asOf)}, from audit observations. When the issues register module is enabled it replaces this source.`,
    },
    {
      kind: "facts",
      title: "Summary",
      facts: [
        {
          label: "Long-pending serious findings",
          value: String(findings.length),
        },
        { label: "Critical", value: String(critical) },
        { label: "High", value: String(findings.length - critical) },
      ],
    },
    {
      kind: "table",
      title: "Findings with ageing, owner and remediation status",
      columns: [
        { key: "branch", header: "Branch" },
        { key: "title", header: "Finding" },
        { key: "severity", header: "Severity" },
        { key: "age", header: "Age (days)", align: "right" },
        { key: "owner", header: "Owner" },
        { key: "status", header: "Status" },
        { key: "compliance", header: "Remediation" },
        { key: "amount", header: "Amount involved", align: "right" },
      ],
      rows: findings.map((f) => ({
        branch: f.branch ? `${f.branch.code} ${f.branch.name}` : "Head office",
        title: f.title,
        severity: words(f.severity),
        age: daysBetween(f.createdAt, ctx.asOf),
        owner: f.assignedTo?.name ?? "Unassigned",
        status: words(f.status),
        compliance: words(f.complianceItem?.status ?? null),
        amount:
          f.amountInvolved != null
            ? formatAmount(Number(f.amountInvolved))
            : null,
      })),
      emptyText: "No serious finding has been open for more than 90 days.",
    },
    {
      kind: "table",
      title: "Open compliance items by status",
      columns: [
        { key: "status", header: "Compliance status" },
        { key: "count", header: "Items", align: "right" },
      ],
      rows: compliance
        .map((c) => ({ status: words(c.status), count: c._count._all }))
        .sort((a, b) => b.count - a.count),
      emptyText: "No open compliance items.",
    },
  ];
  return sections;
}

// ─── 7. Housekeeping Health Summary ────────────────────────────────────────

const PACK_HOUSEKEEPING_COLUMNS: HousekeepingMetricType[] = [
  "BOOKS_BALANCING",
  "INTER_BRANCH",
  "INTER_BANK",
  "SUSPENSE",
  "SUNDRY",
  "CLEARING",
];

function cellText(e: EvaluatedReading | undefined): PackCell {
  if (!e || !e.rag) return "—";
  const parts = e.measures
    .filter((m) => m.value != null)
    .map((m) =>
      m.measure === "AMOUNT"
        ? formatAmount(m.value as number)
        : m.measure === "AGE_DAYS"
          ? `${m.value}d`
          : String(m.value),
    );
  return `${e.rag}${parts.length ? ` · ${parts.join(" / ")}` : ""}`;
}

export async function loadHousekeepingSections(
  tenantId: string,
  ctx: InspectionPackContext,
): Promise<PackSection[]> {
  const asOfPeriod = `${ctx.asOf.getFullYear()}-${String(ctx.asOf.getMonth() + 1).padStart(2, "0")}`;
  const db = prismaForTenant(tenantId);
  const latest = await db.housekeepingMetric.findFirst({
    where: { tenantId, period: { lte: asOfPeriod, gte: "1900-01" } },
    select: { tenantId: true, period: true },
    orderBy: { period: "desc" },
  });
  if (latest && latest.tenantId !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  if (!latest) {
    return [
      {
        kind: "note",
        text: "No housekeeping metrics have been recorded yet. Record them under Risk MIS, Housekeeping.",
      },
    ];
  }
  const summary = await getHousekeepingSummary(tenantId, latest.period);
  const sections: PackSection[] = [
    {
      kind: "facts",
      title: `Position for ${monthPeriodLabel(summary.period)}`,
      facts: [
        {
          label: "Branches reporting",
          value: String(summary.rows.length - summary.branchesByRag.NONE),
        },
        { label: "Red", value: String(summary.branchesByRag.RED) },
        { label: "Amber", value: String(summary.branchesByRag.AMBER) },
        { label: "Green", value: String(summary.branchesByRag.GREEN) },
        {
          label: "Housekeeping health",
          value:
            summary.healthPercent == null
              ? "—"
              : `${summary.healthPercent}% of reporting branches green`,
        },
        {
          label: "Escalated (oldest entry past red age)",
          value: String(
            summary.rows.filter((r) => r.escalations.length).length,
          ),
        },
      ],
    },
    {
      kind: "table",
      title: "Branch-wise reconciliation, suspense/sundry ageing and clearing",
      columns: [
        { key: "branch", header: "Branch" },
        { key: "overall", header: "Overall" },
        ...PACK_HOUSEKEEPING_COLUMNS.map((t) => ({
          key: t,
          header: getMetricDefinition(t).label,
        })),
      ],
      rows: summary.rows
        .filter((r) => r.rag)
        .map((r) => {
          const row: Record<string, PackCell> = {
            branch: `${r.branch.code} ${r.branch.name}`,
            overall: r.rag,
          };
          for (const t of PACK_HOUSEKEEPING_COLUMNS)
            row[t] = cellText(r.cells[t]);
          return row;
        }),
      emptyText: "No branch reported for this period.",
    },
    {
      kind: "table",
      title: "Metric totals across branches",
      columns: [
        { key: "metric", header: "Metric" },
        { key: "red", header: "Red", align: "right" },
        { key: "amber", header: "Amber", align: "right" },
        { key: "green", header: "Green", align: "right" },
        { key: "missing", header: "Not reported", align: "right" },
      ],
      rows: summary.totals.map((t) => ({
        metric: getMetricDefinition(t.metricType).label,
        red: t.red,
        amber: t.amber,
        green: t.green,
        missing: t.missing,
      })),
      emptyText: "—",
    },
  ];
  return sections;
}

// ─── Registration ──────────────────────────────────────────────────────────

let registered = false;

export function registerCoreInspectionProviders(): void {
  if (registered) return;
  registered = true;
  registerInspectionComponentProvider({
    id: "core.annual_plan",
    componentId: "ANNUAL_PLAN",
    requiredFlag: null,
    priority: 0,
    load: (ctx) => loadAnnualPlanSections(ctx.tenantId, ctx),
  });
  registerInspectionComponentProvider({
    id: "core.serious_findings",
    componentId: "SERIOUS_FINDINGS",
    requiredFlag: null,
    priority: 0,
    load: (ctx) => loadSeriousFindingSections(ctx.tenantId, ctx),
  });
  registerInspectionComponentProvider({
    id: "risk_mis.housekeeping",
    componentId: "HOUSEKEEPING",
    requiredFlag: MODULE_FLAGS.riskMis,
    priority: 0,
    load: (ctx) => loadHousekeepingSections(ctx.tenantId, ctx),
  });
}
