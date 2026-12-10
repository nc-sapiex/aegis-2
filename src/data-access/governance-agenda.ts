import "server-only";
import { prismaForTenant } from "./prisma";
import { getAcbEligibleItems } from "./compliance-items";
import { SDD_AGENDA_SECTION_PROVIDERS } from "./sdd-pack-providers";
import type { AuthSession as Session } from "@/lib/auth";
import { formatAmount } from "@/lib/format-amount";
import { getQuarterLabel, type Quarter } from "@/lib/fiscal-year";
import {
  ageingProfile,
  assembleAgendaPack,
  EXTERNAL_SECTION_KEYS,
  formatDay,
  humanize,
  notConnectedSection,
  percent,
  ratingDistribution,
  section,
  type AgendaPack,
  type AgendaSection,
  type ExternalSectionKey,
} from "@/lib/governance-agenda";
import {
  addDays,
  buildReviewCalendar,
  daysBetween,
  fiscalYearOf,
  periodContaining,
  policyReviewState,
  type ReviewFrequency,
} from "@/lib/governance-calendar-engine";

/**
 * ACB agenda builder — live data → AgendaPack (SDD p67).
 *
 * Each section reads current tenant data; nothing here writes. The pack is
 * rendered to PDF/XLSX by /api/governance/agenda-pack and may be attached to
 * a meeting as a snapshot by attachAgendaPack.
 */

function assertTenant(
  rows: ReadonlyArray<{ tenantId: string }>,
  tenantId: string,
): void {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

/** Observation statuses that mean "issued and not yet closed". */
const OPEN_ISSUED = ["ISSUED", "RESPONSE", "COMPLIANCE"] as const;
const CLOSED_COMPLIANCE = ["CLOSED", "COMPLIANT"] as const;
const MAX_ROWS = 50;

export interface AgendaContext {
  today: Date;
}

// ─── Extension point ────────────────────────────────────────────────────────

/**
 * EXTENSION POINT for sections other SDD modules supply. A module adds its
 * provider here (one line, one import) when it ships:
 *
 *   irac_deviations          ← M16 IRAC & provisioning engine
 *   regulatory_observations  ← M19 regulatory hub (RBI / statutory paras, ATR)
 *   concurrent_escalations   ← M15 concurrent audit serious-irregularity escalations
 *   data_exceptions          ← M10 continuous auditing, open high-severity exceptions
 *
 * A provider must read through prismaForTenant(session.user.tenantId) and
 * return a section built with `section()` from @/lib/governance-agenda. It is
 * only called when the supplying module's flag is on (the caller checks).
 * Until a provider is registered the pack prints a "not connected" section.
 */
export type AgendaSectionProvider = (
  session: Session,
  ctx: AgendaContext,
) => Promise<AgendaSection>;

export const AGENDA_SECTION_PROVIDERS: Partial<
  Record<ExternalSectionKey, AgendaSectionProvider>
> = {
  // M16 IRAC, M19 regulatory hub, M15 concurrent audit, M10 continuous
  // auditing (./sdd-pack-providers)
  ...SDD_AGENDA_SECTION_PROVIDERS,
};

const EXTERNAL_TITLES: Record<ExternalSectionKey, string> = {
  irac_deviations: "IRAC deviation summary",
  regulatory_observations:
    "Compliance on RBI inspection and statutory audit observations",
  concurrent_escalations: "Concurrent audit escalations",
  data_exceptions: "Open high-severity data exceptions",
};

async function externalSection(
  key: ExternalSectionKey,
  session: Session,
  ctx: AgendaContext,
): Promise<AgendaSection> {
  const provider = AGENDA_SECTION_PROVIDERS[key];
  if (!provider) return notConnectedSection(key, EXTERNAL_TITLES[key]);
  try {
    return await provider(session, ctx);
  } catch (error) {
    console.error(`agenda provider ${key} failed`, error);
    return {
      ...notConnectedSection(key, EXTERNAL_TITLES[key]),
      note: `${EXTERNAL_SECTION_KEYS[key]} could not supply this section when the pack was built.`,
    };
  }
}

// ─── Core sections ──────────────────────────────────────────────────────────

async function seriousIrregularities(
  session: Session,
  ctx: AgendaContext,
): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const rows = await prismaForTenant(tenantId).observation.findMany({
    where: {
      tenantId,
      severity: { in: ["CRITICAL", "HIGH"] },
      status: { in: [...OPEN_ISSUED] },
    },
    orderBy: [{ severity: "desc" }, { createdAt: "asc" }],
    select: {
      tenantId: true,
      title: true,
      severity: true,
      status: true,
      amountInvolved: true,
      createdAt: true,
      branch: { select: { name: true } },
    },
  });
  assertTenant(rows, tenantId);
  const critical = rows.filter((r) => r.severity === "CRITICAL").length;
  const ages = rows.map((r) => daysBetween(r.createdAt, ctx.today));
  const profile = ageingProfile(ages);
  return section({
    key: "serious_irregularities",
    title: "Serious irregularities (Critical and High observations open)",
    source: "Observations issued to branches and not yet closed",
    figures: [
      { label: "Open", value: rows.length },
      { label: "Critical", value: critical },
      { label: "High", value: rows.length - critical },
      ...Object.entries(profile).map(([label, value]) => ({
        label: `${label} days`,
        value,
      })),
    ],
    columns: ["Branch", "Observation", "Severity", "Status", "Amount", "Days"],
    rows: rows
      .slice(0, MAX_ROWS)
      .map((r, i) => [
        r.branch?.name ?? "Head office",
        r.title,
        humanize(r.severity),
        humanize(r.status),
        r.amountInvolved ? formatAmount(r.amountInvolved.toString()) : "",
        ages[i],
      ]),
    note:
      rows.length > MAX_ROWS
        ? `First ${MAX_ROWS} of ${rows.length}, oldest first within severity.`
        : undefined,
  });
}

async function frauds(
  session: Session,
  ctx: AgendaContext,
): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const rows = await prismaForTenant(tenantId).observation.findMany({
    where: {
      tenantId,
      riskCategory: { contains: "fraud", mode: "insensitive" },
      status: { not: "DRAFT" },
    },
    orderBy: { createdAt: "desc" },
    select: {
      tenantId: true,
      title: true,
      status: true,
      amountInvolved: true,
      createdAt: true,
      branch: { select: { name: true } },
    },
  });
  assertTenant(rows, tenantId);
  const open = rows.filter((r) => r.status !== "CLOSED");
  const amount = open.reduce(
    (sum, r) => sum + (r.amountInvolved ? Number(r.amountInvolved) : 0),
    0,
  );
  return section({
    key: "frauds",
    title: "Fraud and vigilance cases",
    source: "Observations with a fraud risk category",
    note: "Fraud cases are observations whose risk category mentions fraud. Dedicated fraud case tracking arrives with the issues module (M12).",
    figures: [
      { label: "Open cases", value: open.length },
      { label: "Closed", value: rows.length - open.length },
      { label: "Amount involved (open)", value: formatAmount(amount) },
    ],
    columns: ["Branch", "Case", "Status", "Amount", "Reported", "Days"],
    rows: open
      .slice(0, MAX_ROWS)
      .map((r) => [
        r.branch?.name ?? "Head office",
        r.title,
        humanize(r.status),
        r.amountInvolved ? formatAmount(r.amountInvolved.toString()) : "",
        formatDay(r.createdAt),
        daysBetween(r.createdAt, ctx.today),
      ]),
  });
}

async function complianceStatus(session: Session): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const [items, requirements, acbEscalated] = await Promise.all([
    db.complianceItem.groupBy({
      by: ["status"],
      where: { tenantId },
      _count: { _all: true },
    }),
    db.complianceRequirement.groupBy({
      by: ["status"],
      where: { tenantId },
      _count: { _all: true },
    }),
    // Same set the ACB report builder (/compliance/acb) consolidates.
    getAcbEligibleItems(session),
  ]);
  const itemTotal = items.reduce((s, g) => s + g._count._all, 0);
  const itemClosed = items
    .filter((g) =>
      (CLOSED_COMPLIANCE as readonly string[]).includes(g.status as string),
    )
    .reduce((s, g) => s + g._count._all, 0);
  const reqTotal = requirements.reduce((s, g) => s + g._count._all, 0);
  const reqCompliant = requirements
    .filter((g) => g.status === "COMPLIANT")
    .reduce((s, g) => s + g._count._all, 0);
  return section({
    key: "compliance_status",
    title: "Compliance status summary",
    source:
      "Compliance on audit observations and the bank's RBI compliance register",
    figures: [
      { label: "Audit compliance items", value: itemTotal },
      {
        label: "Closed or compliant",
        value: `${percent(itemClosed, itemTotal)}%`,
      },
      { label: "RBI requirements tracked", value: reqTotal },
      {
        label: "Escalated to the ACB (level 4+ or ACE review)",
        value: acbEscalated.length,
      },
      {
        label: "RBI requirements compliant",
        value: `${percent(reqCompliant, reqTotal)}%`,
      },
    ],
    columns: ["Register", "Status", "Count"],
    rows: [
      ...items
        .sort((a, b) => b._count._all - a._count._all)
        .map((g) => [
          "Audit observations",
          humanize(g.status as string),
          g._count._all,
        ]),
      ...requirements
        .sort((a, b) => b._count._all - a._count._all)
        .map((g) => [
          "RBI compliance register",
          humanize(g.status as string),
          g._count._all,
        ]),
    ],
  });
}

async function overdueItems(
  session: Session,
  ctx: AgendaContext,
): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const [items, actions] = await Promise.all([
    db.complianceItem.findMany({
      where: {
        tenantId,
        dueDate: { lt: ctx.today },
        status: { notIn: [...CLOSED_COMPLIANCE] },
      },
      orderBy: { dueDate: "asc" },
      select: {
        tenantId: true,
        dueDate: true,
        status: true,
        escalationLevel: true,
        branch: { select: { name: true } },
        observation: { select: { title: true, severity: true } },
      },
    }),
    db.committeeActionItem.findMany({
      where: { tenantId, status: "OPEN", dueDate: { lt: ctx.today } },
      orderBy: { dueDate: "asc" },
      select: {
        tenantId: true,
        description: true,
        dueDate: true,
        owner: { select: { name: true } },
        meeting: { select: { committee: { select: { name: true } } } },
      },
    }),
  ]);
  assertTenant([...items, ...actions], tenantId);
  const overdueDays = items.map((i) => daysBetween(i.dueDate, ctx.today));
  const profile = ageingProfile(overdueDays);
  return section({
    key: "overdue_items",
    title: "Overdue compliance and committee action items",
    source:
      "Compliance items past their due date; open committee action items past due",
    figures: [
      { label: "Compliance items overdue", value: items.length },
      { label: "Committee actions overdue", value: actions.length },
      ...Object.entries(profile).map(([label, value]) => ({
        label: `Overdue ${label} days`,
        value,
      })),
    ],
    columns: ["Kind", "Where", "Item", "Due", "Days overdue"],
    rows: [
      ...items
        .slice(0, MAX_ROWS)
        .map((i, idx) => [
          `Compliance (${humanize(i.observation.severity)})`,
          i.branch?.name ?? "Head office",
          i.observation.title,
          formatDay(i.dueDate),
          overdueDays[idx],
        ]),
      ...actions.map((a) => [
        "Committee action",
        a.meeting.committee.name,
        `${a.description}${a.owner ? ` (${a.owner.name})` : ""}`,
        formatDay(a.dueDate),
        a.dueDate ? daysBetween(a.dueDate, ctx.today) : "",
      ]),
    ],
  });
}

async function auditPlanProgress(
  session: Session,
  ctx: AgendaContext,
): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const fy = fiscalYearOf(ctx.today);
  const plans = await prismaForTenant(tenantId).auditPlan.findMany({
    where: { tenantId, year: fy },
    orderBy: { quarter: "asc" },
    select: {
      tenantId: true,
      quarter: true,
      status: true,
      engagements: {
        where: { tenantId },
        select: { status: true, auditType: true },
      },
    },
  });
  assertTenant(plans, tenantId);
  const all = plans.flatMap((p) => p.engagements);
  const done = all.filter((e) => e.status === "COMPLETED").length;
  const cancelled = all.filter((e) => e.status === "CANCELLED").length;
  const byType = new Map<string, { total: number; done: number }>();
  for (const e of all) {
    const t = e.auditType ?? "RBIA";
    const agg = byType.get(t) ?? { total: 0, done: 0 };
    agg.total++;
    if (e.status === "COMPLETED") agg.done++;
    byType.set(t, agg);
  }
  return section({
    key: "audit_plan_progress",
    title: "Audit plan progress",
    source: `Quarterly audit plans and engagements, FY ${fy}-${String((fy + 1) % 100).padStart(2, "0")}`,
    figures: [
      { label: "Engagements planned", value: all.length - cancelled },
      { label: "Completed", value: done },
      {
        label: "Completion",
        value: `${percent(done, all.length - cancelled)}%`,
      },
      ...[...byType.entries()].map(([type, agg]) => ({
        label: `${humanize(type)} completed`,
        value: `${agg.done} of ${agg.total}`,
      })),
    ],
    columns: [
      "Quarter",
      "Plan status",
      "Engagements",
      "Completed",
      "In progress",
      "Not started",
    ],
    rows: plans.map((p) => {
      const e = p.engagements.filter((x) => x.status !== "CANCELLED");
      const completed = e.filter((x) => x.status === "COMPLETED").length;
      const notStarted = e.filter(
        (x) => x.status === "PLANNED" || x.status === "TEAM_ASSIGNED",
      ).length;
      return [
        getQuarterLabel(p.quarter as Quarter),
        humanize(p.status),
        e.length,
        completed,
        e.length - completed - notStarted,
        notStarted,
      ];
    }),
  });
}

async function rbiaRatings(session: Session): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const scores = await prismaForTenant(tenantId).branchRbiaScore.findMany({
    where: { tenantId, frozenAt: { not: null } },
    orderBy: { frozenAt: "desc" },
    select: {
      tenantId: true,
      branchId: true,
      ratingBand: true,
      compositeScore: true,
      frozenAt: true,
      engagement: { select: { branch: { select: { name: true } } } },
    },
  });
  assertTenant(scores, tenantId);
  // Latest frozen score per branch.
  const latest = new Map<string, (typeof scores)[number]>();
  for (const s of scores)
    if (!latest.has(s.branchId)) latest.set(s.branchId, s);
  const rows = [...latest.values()].sort(
    (a, b) => Number(a.compositeScore) - Number(b.compositeScore),
  );
  return section({
    key: "rbia_ratings",
    title: "RBIA branch ratings",
    source: "Latest frozen RBIA score per branch, weakest first",
    figures: ratingDistribution(rows.map((r) => r.ratingBand)),
    columns: ["Branch", "Rating", "Score", "Frozen on"],
    rows: rows
      .slice(0, MAX_ROWS)
      .map((r) => [
        r.engagement.branch?.name ?? "",
        humanize(r.ratingBand),
        Number(r.compositeScore).toFixed(2),
        formatDay(r.frozenAt),
      ]),
  });
}

async function boardCalendar(
  session: Session,
  ctx: AgendaContext,
): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const [items, completions] = await Promise.all([
    db.boardReviewItem.findMany({ where: { tenantId, isActive: true } }),
    db.boardReviewCompletion.findMany({ where: { tenantId } }),
  ]);
  assertTenant([...items, ...completions], tenantId);
  const occurrences = buildReviewCalendar(
    items.map((i) => ({
      id: i.id,
      title: i.title,
      frequency: i.frequency as ReviewFrequency,
      dueDayOffset: i.dueDayOffset,
      activeFrom: i.createdAt,
    })),
    completions,
    {
      from: addDays(ctx.today, -365),
      to: addDays(ctx.today, 45),
      today: ctx.today,
    },
  ).filter((o) => o.status === "OVERDUE" || o.status === "DUE_SOON");
  return section({
    key: "board_calendar",
    title: "Mandated Board / ACB reviews due or overdue",
    source: "Board review calendar",
    figures: [
      {
        label: "Overdue",
        value: occurrences.filter((o) => o.status === "OVERDUE").length,
      },
      {
        label: "Due in 14 days",
        value: occurrences.filter((o) => o.status === "DUE_SOON").length,
      },
    ],
    columns: ["Review", "Period", "Due", "Status"],
    rows: occurrences.map((o) => [
      o.title,
      o.periodLabel,
      formatDay(o.dueDate),
      o.status === "OVERDUE" ? `Overdue ${o.daysOverdue} days` : "Due soon",
    ]),
  });
}

async function policyReviews(
  session: Session,
  ctx: AgendaContext,
): Promise<AgendaSection> {
  const tenantId = session.user.tenantId;
  const policies = await prismaForTenant(tenantId).policyDocument.findMany({
    where: { tenantId, status: { not: "SUPERSEDED" } },
    orderBy: { reviewDueDate: "asc" },
    select: {
      tenantId: true,
      name: true,
      category: true,
      version: true,
      reviewDueDate: true,
      owner: { select: { name: true } },
    },
  });
  assertTenant(policies, tenantId);
  const flagged = policies
    .map((p) => ({ p, state: policyReviewState(p.reviewDueDate, ctx.today) }))
    .filter(({ state }) => state === "OVERDUE" || state === "DUE_SOON");
  return section({
    key: "policy_reviews",
    title: "Policies due or overdue for review",
    source: "Policy library",
    figures: [
      { label: "Policies in force", value: policies.length },
      {
        label: "Overdue for review",
        value: flagged.filter((f) => f.state === "OVERDUE").length,
      },
      {
        label: "Due in 30 days",
        value: flagged.filter((f) => f.state === "DUE_SOON").length,
      },
    ],
    columns: ["Policy", "Category", "Version", "Review due", "Owner"],
    rows: flagged.map(({ p }) => [
      p.name,
      humanize(p.category),
      p.version,
      formatDay(p.reviewDueDate),
      p.owner?.name ?? "",
    ]),
  });
}

// ─── Pack ───────────────────────────────────────────────────────────────────

export interface BuildAgendaPackOptions {
  committeeName?: string;
  meetingDate?: Date | null;
  today?: Date;
  generatedBy?: string;
  /** Module flags enabled for the tenant; gates external providers. */
  enabledFeatures?: ReadonlySet<string>;
}

const EXTERNAL_FLAGS: Record<ExternalSectionKey, string> = {
  irac_deviations: "irac",
  regulatory_observations: "regulatory_hub",
  concurrent_escalations: "concurrent_audit",
  data_exceptions: "continuous_auditing",
};

export async function buildAgendaPack(
  session: Session,
  options: BuildAgendaPackOptions = {},
): Promise<AgendaPack> {
  const today = options.today ?? new Date();
  const ctx: AgendaContext = { today };
  const enabled = options.enabledFeatures ?? new Set<string>();

  const external = (Object.keys(EXTERNAL_TITLES) as ExternalSectionKey[]).map(
    (key) =>
      enabled.has(EXTERNAL_FLAGS[key])
        ? externalSection(key, session, ctx)
        : Promise.resolve(notConnectedSection(key, EXTERNAL_TITLES[key])),
  );

  const sections = await Promise.all([
    seriousIrregularities(session, ctx),
    frauds(session, ctx),
    complianceStatus(session),
    overdueItems(session, ctx),
    auditPlanProgress(session, ctx),
    rbiaRatings(session),
    boardCalendar(session, ctx),
    policyReviews(session, ctx),
    ...external,
  ]);

  return assembleAgendaPack({
    title: "ACB meeting pack",
    committeeName: options.committeeName ?? "Audit Committee of the Board",
    periodLabel: periodContaining("QUARTERLY", today).label,
    meetingDate: options.meetingDate ? options.meetingDate.toISOString() : null,
    generatedAt: today.toISOString(),
    generatedBy: options.generatedBy ?? "",
    sections,
  });
}
