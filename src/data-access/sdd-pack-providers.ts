import "server-only";

import { prismaForTenant } from "./prisma";
import { getBranchNameMap } from "./irac";
import type { AgendaContext, AgendaSectionProvider } from "./governance-agenda";
import {
  registerInspectionComponentProvider,
  type InspectionPackContext,
} from "./inspection-pack-registry";
import type { ExternalSectionKey } from "@/lib/governance-agenda";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  concurrentAgendaSection,
  concurrentPackSections,
  dataExceptionAgendaSection,
  iracAgendaSection,
  iracPackSections,
  regulatoryAgendaSection,
  regulatoryPackSections,
  seriousIssuePackSections,
  type ConcurrentEntryInput,
  type ConcurrentEscalationInput,
  type DataExceptionInput,
  type IracDeviationInput,
  type RegulatoryParaInput,
  type SeriousIssueInput,
} from "@/lib/sdd-pack-sections";

/**
 * Providers that feed SDD module data into the ACB agenda pack
 * (AGENDA_SECTION_PROVIDERS in ./governance-agenda.ts) and the RBI inspection
 * support pack (./inspection-pack-registry.ts). Read-only. Each one is gated
 * on its module flag: the agenda builder calls a provider only when the flag
 * in its EXTERNAL_FLAGS is on, and the inspection pack loads a component
 * provider only when its requiredFlag is on. The mapping to sections is pure
 * and tested in src/lib/__tests__/sdd-pack-sections.test.ts.
 */

function assertTenant(
  rows: ReadonlyArray<{ tenantId: string }>,
  tenantId: string,
): void {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

// ─── Loaders ────────────────────────────────────────────────────────────────

/** The latest completed IRAC run and its exceptions, labelled by branch. */
export async function loadIracDeviations(
  tenantId: string,
): Promise<IracDeviationInput> {
  const db = prismaForTenant(tenantId);
  const run = await db.iracRun.findFirst({
    where: { tenantId },
    orderBy: { completedAt: "desc" },
    select: {
      id: true,
      tenantId: true,
      asOnDate: true,
      completedAt: true,
      accountCount: true,
    },
  });
  if (!run) return { run: null, exceptions: [] };
  assertTenant([run], tenantId);
  const [rows, branches] = await Promise.all([
    db.iracException.findMany({
      where: { tenantId, runId: run.id },
      select: { tenantId: true, branchId: true, type: true, amount: true },
    }),
    getBranchNameMap(tenantId),
  ]);
  assertTenant(rows, tenantId);
  return {
    run: {
      asOnDate: run.asOnDate,
      completedAt: run.completedAt,
      accountCount: run.accountCount,
    },
    exceptions: rows.map((r) => {
      const b = branches.get(r.branchId);
      return {
        branchLabel: b ? `${b.code} · ${b.name}` : "Unknown branch",
        type: r.type,
        amount: Number(r.amount),
      };
    }),
  };
}

/** Every regulatory observation para, with its linked issue's status. */
export async function loadRegulatoryParas(
  tenantId: string,
): Promise<RegulatoryParaInput[]> {
  const rows = await prismaForTenant(tenantId).regulatoryObservation.findMany({
    where: { tenantId },
    select: {
      tenantId: true,
      source: true,
      referenceNo: true,
      paraNo: true,
      severity: true,
      atrStatus: true,
      dateReceived: true,
      responseDueDate: true,
      issue: { select: { status: true } },
    },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    source: r.source,
    referenceNo: r.referenceNo,
    paraNo: r.paraNo,
    severity: r.severity,
    atrStatus: r.atrStatus,
    dateReceived: r.dateReceived,
    responseDueDate: r.responseDueDate,
    issueStatus: r.issue?.status ?? null,
  }));
}

/** Concurrent audit escalations escalated on or after `since`. */
export async function loadConcurrentEscalations(
  tenantId: string,
  since: Date,
  until?: Date,
): Promise<ConcurrentEscalationInput[]> {
  const rows = await prismaForTenant(
    tenantId,
  ).concurrentAuditEscalation.findMany({
    where: {
      tenantId,
      escalatedAt: { gte: since, ...(until ? { lte: until } : {}) },
    },
    orderBy: { escalatedAt: "desc" },
    select: {
      tenantId: true,
      escalatedAt: true,
      entry: {
        select: {
          scopeArea: true,
          checkpointCode: true,
          amountInvolved: true,
          linkedObservationId: true,
          period: {
            select: {
              assignment: {
                select: {
                  hoFunction: true,
                  branch: { select: { code: true, name: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => {
    const a = r.entry.period.assignment;
    return {
      escalatedAt: r.escalatedAt,
      entityLabel: a.branch
        ? `${a.branch.code} · ${a.branch.name}`
        : `HO · ${a.hoFunction ?? "Function"}`,
      scopeArea: r.entry.scopeArea,
      checkpointCode: r.entry.checkpointCode,
      amount:
        r.entry.amountInvolved === null ? null : Number(r.entry.amountInvolved),
      linkedToObservation: r.entry.linkedObservationId !== null,
    };
  });
}

/** Concurrent audit checkpoints entered between `from` and `to`. */
export async function loadConcurrentEntries(
  tenantId: string,
  from: Date,
  to: Date,
): Promise<ConcurrentEntryInput[]> {
  const rows = await prismaForTenant(tenantId).concurrentAuditEntry.findMany({
    where: { tenantId, enteredAt: { gte: from, lte: to } },
    select: {
      tenantId: true,
      scopeArea: true,
      status: true,
      amountInvolved: true,
    },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    scopeArea: r.scopeArea,
    status: r.status,
    amount: r.amountInvolved === null ? null : Number(r.amountInvolved),
  }));
}

/** Open Critical/High issues (the pure mapping applies the age cut). */
export async function loadSeriousIssues(
  tenantId: string,
): Promise<SeriousIssueInput[]> {
  const rows = await prismaForTenant(tenantId).issue.findMany({
    where: {
      tenantId,
      severity: { in: ["CRITICAL", "HIGH"] },
      status: { notIn: ["CLOSED", "ACCEPTED_RISK"] },
    },
    orderBy: { createdAt: "asc" },
    take: 500,
    select: {
      tenantId: true,
      issueCode: true,
      title: true,
      source: true,
      severity: true,
      status: true,
      createdAt: true,
      dueDate: true,
      owner: { select: { name: true } },
    },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    issueCode: r.issueCode,
    title: r.title,
    source: r.source,
    severity: r.severity,
    status: r.status,
    createdAt: r.createdAt,
    dueDate: r.dueDate,
    ownerName: r.owner?.name ?? null,
  }));
}

/** Open Critical/High data exceptions from continuous-auditing rule runs. */
export async function loadOpenDataExceptions(
  tenantId: string,
): Promise<DataExceptionInput[]> {
  const rows = await prismaForTenant(tenantId).dataException.findMany({
    where: {
      tenantId,
      severity: { in: ["CRITICAL", "HIGH"] },
      status: { in: ["OPEN", "UNDER_REVIEW", "ESCALATED"] },
    },
    orderBy: { detectedAt: "asc" },
    take: 500,
    select: {
      tenantId: true,
      severity: true,
      status: true,
      branchCode: true,
      summary: true,
      detectedAt: true,
      rule: { select: { code: true, name: true } },
    },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    ruleCode: r.rule.code,
    ruleName: r.rule.name,
    severity: r.severity,
    status: r.status,
    branchLabel: r.branchCode ?? "—",
    summary: r.summary,
    detectedAt: r.detectedAt,
  }));
}

// ─── ACB agenda providers ───────────────────────────────────────────────────

const CONCURRENT_AGENDA_DAYS = 90;

export const SDD_AGENDA_SECTION_PROVIDERS: Record<
  ExternalSectionKey,
  AgendaSectionProvider
> = {
  irac_deviations: async (session) =>
    iracAgendaSection(await loadIracDeviations(session.user.tenantId)),
  regulatory_observations: async (session, ctx: AgendaContext) =>
    regulatoryAgendaSection(
      await loadRegulatoryParas(session.user.tenantId),
      ctx.today,
    ),
  concurrent_escalations: async (session, ctx: AgendaContext) => {
    const since = new Date(
      ctx.today.getTime() - CONCURRENT_AGENDA_DAYS * 24 * 60 * 60 * 1000,
    );
    return concurrentAgendaSection(
      await loadConcurrentEscalations(session.user.tenantId, since),
      ctx.today,
      CONCURRENT_AGENDA_DAYS,
    );
  },
  data_exceptions: async (session, ctx: AgendaContext) =>
    dataExceptionAgendaSection(
      await loadOpenDataExceptions(session.user.tenantId),
      ctx.today,
    ),
};

// ─── RBI inspection pack providers ──────────────────────────────────────────

export const SDD_INSPECTION_PROVIDERS = [
  {
    id: "irac.deviations",
    componentId: "IRAC_DEVIATIONS",
    requiredFlag: MODULE_FLAGS.irac,
    priority: 10,
    load: async (ctx: InspectionPackContext) =>
      iracPackSections(await loadIracDeviations(ctx.tenantId)),
  },
  {
    id: "regulatory_hub.rbi_follow_up",
    componentId: "RBI_FOLLOW_UP",
    requiredFlag: MODULE_FLAGS.regulatoryHub,
    priority: 10,
    load: async (ctx: InspectionPackContext) =>
      regulatoryPackSections(await loadRegulatoryParas(ctx.tenantId), ctx.asOf),
  },
  {
    id: "concurrent_audit.summary",
    componentId: "CONCURRENT_AUDIT",
    requiredFlag: MODULE_FLAGS.concurrentAudit,
    priority: 10,
    load: async (ctx: InspectionPackContext) => {
      const [entries, escalations] = await Promise.all([
        loadConcurrentEntries(ctx.tenantId, ctx.fyStart, ctx.fyEnd),
        loadConcurrentEscalations(ctx.tenantId, ctx.fyStart, ctx.fyEnd),
      ]);
      return concurrentPackSections(entries, escalations);
    },
  },
  {
    // Supersedes core.serious_findings (priority 0) while the flag is on.
    id: "issues.serious_findings",
    componentId: "SERIOUS_FINDINGS",
    requiredFlag: MODULE_FLAGS.issues,
    priority: 10,
    load: async (ctx: InspectionPackContext) =>
      seriousIssuePackSections(await loadSeriousIssues(ctx.tenantId), ctx.asOf),
  },
] as const;

let registered = false;

export function registerSddInspectionProviders(): void {
  if (registered) return;
  registered = true;
  for (const provider of SDD_INSPECTION_PROVIDERS) {
    registerInspectionComponentProvider(provider);
  }
}
