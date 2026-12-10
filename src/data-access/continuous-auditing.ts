import "server-only";
import { prismaForTenant } from "@/lib/prisma";
import { Role, hasPermission } from "@/lib/permissions";
import { CA_DOMAINS, type CaDomain } from "@/lib/ca-data-schemas";
import { readableUploadWhere } from "./continuous-auditing-runner";
import type { DataQualityReport } from "@/lib/ca-data-schemas";
import {
  branchesBreaching,
  computeCoverage,
  coveragePct,
  weeklyTrend,
  type BranchExceptionCount,
  type CoverageSummary,
  type WeekBucket,
} from "@/lib/ca-monitoring";
import type { DataExceptionStatus } from "@/lib/ca-exception-workflow";

/**
 * Continuous auditing reads (SDD M10). Every read names tenantId and every
 * returned row is checked against it (step 4 of the DAL pattern).
 */

function assertTenant(rows: { tenantId: string | null }[], tenantId: string) {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
}

type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

async function userNames(
  tenantId: string,
  ids: (string | null)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (unique.length === 0) return new Map();
  const users = await prismaForTenant(tenantId).user.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, name: true, tenantId: true },
  });
  assertTenant(users, tenantId);
  return new Map(users.map((u) => [u.id, u.name]));
}

// ─── Uploads ─────────────────────────────────────────────────────────────────

export type CaUploadRow = {
  id: string;
  domain: CaDomain;
  sourceKind: string;
  fileName: string;
  asOfDate: string;
  totalRows: number;
  validRows: number;
  missingCount: number;
  invalidCount: number;
  duplicateCount: number;
  rejectedFile: boolean;
  uploadedBy: string | null;
  createdAt: string;
};

function toUploadRow(
  u: {
    id: string;
    domain: CaDomain;
    sourceKind: string;
    fileName: string;
    asOfDate: Date;
    totalRows: number;
    validRows: number;
    qualityReport: unknown;
    uploadedById: string | null;
    createdAt: Date;
  },
  names: Map<string, string>,
): CaUploadRow {
  const report = u.qualityReport as DataQualityReport;
  return {
    id: u.id,
    domain: u.domain,
    sourceKind: u.sourceKind,
    fileName: u.fileName,
    asOfDate: u.asOfDate.toISOString().slice(0, 10),
    totalRows: u.totalRows,
    validRows: u.validRows,
    missingCount: report.missingCount ?? 0,
    invalidCount: report.invalidCount ?? 0,
    duplicateCount: report.duplicateCount ?? 0,
    rejectedFile: (report.missingColumns ?? []).length > 0,
    uploadedBy: u.uploadedById ? (names.get(u.uploadedById) ?? null) : null,
    createdAt: u.createdAt.toISOString(),
  };
}

export async function listCaUploads(
  tenantId: string,
  limit = 50,
): Promise<CaUploadRow[]> {
  const uploads = await prismaForTenant(tenantId).caDataUpload.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  assertTenant(uploads, tenantId);
  const names = await userNames(
    tenantId,
    uploads.map((u) => u.uploadedById),
  );
  return uploads.map((u) => toUploadRow(u, names));
}

export async function getCaUpload(
  tenantId: string,
  uploadId: string,
): Promise<(CaUploadRow & { report: DataQualityReport }) | null> {
  const upload = await prismaForTenant(tenantId).caDataUpload.findFirst({
    where: { tenantId, id: uploadId },
  });
  if (!upload) return null;
  assertTenant([upload], tenantId);
  const names = await userNames(tenantId, [upload.uploadedById]);
  return {
    ...toUploadRow(upload, names),
    report: upload.qualityReport as unknown as DataQualityReport,
  };
}

// ─── Rules ───────────────────────────────────────────────────────────────────

export type CaRuleRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: string;
  domain: CaDomain;
  severity: Severity;
  definition: unknown;
  isActive: boolean;
  packCode: string | null;
  openExceptions: number;
};

export async function listCaRules(tenantId: string): Promise<CaRuleRow[]> {
  const db = prismaForTenant(tenantId);
  const rules = await db.caRule.findMany({
    where: { tenantId },
    orderBy: [{ category: "asc" }, { code: "asc" }],
  });
  assertTenant(rules, tenantId);
  const open = await db.dataException.groupBy({
    by: ["ruleId"],
    where: { tenantId, status: { in: ["OPEN", "UNDER_REVIEW"] } },
    _count: { _all: true },
  });
  const openByRule = new Map(open.map((o) => [o.ruleId, o._count._all]));
  return rules.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    category: r.category,
    domain: r.domain,
    severity: r.severity,
    definition: r.definition,
    isActive: r.isActive,
    packCode: r.packCode,
    openExceptions: openByRule.get(r.id) ?? 0,
  }));
}

// ─── Exceptions ──────────────────────────────────────────────────────────────

export type DataExceptionFilters = {
  status?: DataExceptionStatus;
  severity?: Severity;
  ruleId?: string;
  branchCode?: string;
  assigneeId?: string;
};

export type DataExceptionRow = {
  id: string;
  ruleId: string;
  ruleCode: string;
  ruleName: string;
  rowRef: string;
  branchCode: string | null;
  severity: Severity;
  status: DataExceptionStatus;
  summary: string;
  detail: Record<string, unknown>;
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
  observationId: string | null;
  detectedAt: string;
};

export const EXCEPTION_PAGE_SIZE = 500;

export async function listDataExceptions(
  tenantId: string,
  filters: DataExceptionFilters,
): Promise<{ rows: DataExceptionRow[]; total: number }> {
  const db = prismaForTenant(tenantId);
  const where = {
    tenantId,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.severity ? { severity: filters.severity } : {}),
    ...(filters.ruleId ? { ruleId: filters.ruleId } : {}),
    ...(filters.branchCode ? { branchCode: filters.branchCode } : {}),
    ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
  };
  const [rows, total] = await Promise.all([
    db.dataException.findMany({
      where: { ...where, tenantId },
      orderBy: [{ detectedAt: "desc" }, { id: "asc" }],
      take: EXCEPTION_PAGE_SIZE,
      include: { rule: { select: { code: true, name: true } } },
    }),
    db.dataException.count({ where: { ...where, tenantId } }),
  ]);
  assertTenant(rows, tenantId);
  const names = await userNames(
    tenantId,
    rows.map((r) => r.assigneeId),
  );
  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      ruleId: r.ruleId,
      ruleCode: r.rule.code,
      ruleName: r.rule.name,
      rowRef: r.rowRef,
      branchCode: r.branchCode,
      severity: r.severity,
      status: r.status,
      summary: r.summary,
      detail: (r.detail ?? {}) as Record<string, unknown>,
      assigneeId: r.assigneeId,
      assigneeName: r.assigneeId ? (names.get(r.assigneeId) ?? null) : null,
      notes: r.notes,
      observationId: r.observationId,
      detectedAt: r.detectedAt.toISOString(),
    })),
  };
}

/** Users who may be assigned an exception: holders of ca:triage. */
export async function listCaAssignees(
  tenantId: string,
): Promise<{ id: string; name: string }[]> {
  const triageRoles = Object.values(Role).filter((r) =>
    hasPermission([r], "ca:triage"),
  );
  const users = await prismaForTenant(tenantId).user.findMany({
    where: { tenantId, status: "ACTIVE", roles: { hasSome: triageRoles } },
    select: { id: true, name: true, tenantId: true },
    orderBy: { name: "asc" },
  });
  assertTenant(users, tenantId);
  return users.map((u) => ({ id: u.id, name: u.name }));
}

/** What an escalated observation can be filed against. */
export async function listEscalationTargets(tenantId: string): Promise<{
  modules: { id: string; name: string }[];
  engagements: { id: string; label: string }[];
}> {
  const db = prismaForTenant(tenantId);
  const [modules, engagements] = await Promise.all([
    db.auditModule.findMany({
      where: { tenantId, isActive: true },
      select: { id: true, name: true, tenantId: true },
      orderBy: { name: "asc" },
    }),
    db.auditEngagement.findMany({
      where: { tenantId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      select: {
        id: true,
        tenantId: true,
        branch: { select: { code: true, name: true } },
        status: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);
  assertTenant(modules, tenantId);
  assertTenant(engagements, tenantId);
  return {
    modules: modules.map((m) => ({ id: m.id, name: m.name })),
    engagements: engagements.map((e) => ({
      id: e.id,
      label: e.branch
        ? `${e.branch.code} ${e.branch.name} (${e.status.replace(/_/g, " ").toLowerCase()})`
        : `Engagement (${e.status.replace(/_/g, " ").toLowerCase()})`,
    })),
  };
}

// ─── Monitoring dashboard ────────────────────────────────────────────────────

export type CaDashboard = {
  statusCounts: Record<DataExceptionStatus, number>;
  openBySeverity: Record<Severity, number>;
  byRule: {
    ruleId: string;
    code: string;
    name: string;
    severity: Severity;
    open: number;
    total: number;
  }[];
  byBranch: BranchExceptionCount[];
  breaching: BranchExceptionCount[];
  trend: WeekBucket[];
  coverage: CoverageSummary;
  branchCoveragePct: number | null;
  lastRun: {
    startedAt: string;
    trigger: string;
    rulesEvaluated: number;
    exceptionsCreated: number;
  } | null;
};

export const EARLY_WARNING_THRESHOLD = 3;
const TREND_WEEKS = 12;

/**
 * Everything the monitoring dashboard shows. `today` ("YYYY-MM-DD") is the
 * caller's date, so the trend window is explicit.
 */
export async function getCaDashboard(
  tenantId: string,
  today: string,
): Promise<CaDashboard> {
  const db = prismaForTenant(tenantId);

  const statusGroups = await db.dataException.groupBy({
    by: ["status"],
    where: { tenantId },
    _count: { _all: true },
  });
  const statusCounts: Record<DataExceptionStatus, number> = {
    OPEN: 0,
    UNDER_REVIEW: 0,
    EXPLAINED: 0,
    ESCALATED: 0,
    CLOSED: 0,
  };
  for (const g of statusGroups) statusCounts[g.status] = g._count._all;

  const openWhere = {
    tenantId,
    status: { in: ["OPEN", "UNDER_REVIEW"] as DataExceptionStatus[] },
  };
  const severityGroups = await db.dataException.groupBy({
    by: ["severity"],
    where: { ...openWhere, tenantId },
    _count: { _all: true },
  });
  const openBySeverity: Record<Severity, number> = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
    CRITICAL: 0,
  };
  for (const g of severityGroups) openBySeverity[g.severity] = g._count._all;

  const [ruleTotals, ruleOpen, rules] = await Promise.all([
    db.dataException.groupBy({
      by: ["ruleId"],
      where: { tenantId },
      _count: { _all: true },
    }),
    db.dataException.groupBy({
      by: ["ruleId"],
      where: { ...openWhere, tenantId },
      _count: { _all: true },
    }),
    db.caRule.findMany({
      where: { tenantId },
      select: {
        id: true,
        code: true,
        name: true,
        severity: true,
        tenantId: true,
        isActive: true,
        domain: true,
      },
    }),
  ]);
  assertTenant(rules, tenantId);
  const openByRule = new Map(ruleOpen.map((g) => [g.ruleId, g._count._all]));
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const byRule = ruleTotals
    .map((g) => {
      const r = ruleById.get(g.ruleId);
      return {
        ruleId: g.ruleId,
        code: r?.code ?? "",
        name: r?.name ?? "",
        severity: (r?.severity ?? "LOW") as Severity,
        open: openByRule.get(g.ruleId) ?? 0,
        total: g._count._all,
      };
    })
    .sort((a, b) => b.open - a.open || b.total - a.total)
    .slice(0, 15);

  const [branchOpen, branchOpenHigh] = await Promise.all([
    db.dataException.groupBy({
      by: ["branchCode"],
      where: { ...openWhere, tenantId },
      _count: { _all: true },
    }),
    db.dataException.groupBy({
      by: ["branchCode"],
      where: {
        ...openWhere,
        tenantId,
        severity: { in: ["HIGH", "CRITICAL"] },
      },
      _count: { _all: true },
    }),
  ]);
  const highByBranch = new Map(
    branchOpenHigh.map((g) => [g.branchCode ?? "", g._count._all]),
  );
  const byBranch: BranchExceptionCount[] = branchOpen
    .map((g) => ({
      // "" = an exception spanning several branches (duplicate/split groups).
      branchCode: g.branchCode ?? "",
      open: g._count._all,
      openHighOrCritical: highByBranch.get(g.branchCode ?? "") ?? 0,
    }))
    .sort(
      (a, b) => b.openHighOrCritical - a.openHighOrCritical || b.open - a.open,
    );

  const windowStart = new Date(`${today}T00:00:00.000Z`);
  windowStart.setUTCDate(windowStart.getUTCDate() - TREND_WEEKS * 7);
  const recent = await db.dataException.findMany({
    where: { tenantId, detectedAt: { gte: windowStart } },
    select: { detectedAt: true, severity: true, tenantId: true },
  });
  assertTenant(recent, tenantId);
  const trend = weeklyTrend(
    recent.map((r) => ({
      detectedOn: r.detectedAt.toISOString(),
      severity: r.severity,
    })),
    today,
    TREND_WEEKS,
  );

  // Coverage from the latest upload per domain and the active rules.
  const activeByDomain = new Map<CaDomain, number>();
  for (const r of rules) {
    if (r.isActive)
      activeByDomain.set(r.domain, (activeByDomain.get(r.domain) ?? 0) + 1);
  }
  // A domain's current dataset is every upload sharing its latest data date
  // (as the runner evaluates it). Row counts sum the files, so a row key
  // repeated across files counts twice here.
  const latest: { domain: CaDomain; ids: string[]; validRows: number }[] = [];
  for (const domain of CA_DOMAINS) {
    const newest = await db.caDataUpload.findFirst({
      where: { ...readableUploadWhere(tenantId, domain), tenantId },
      orderBy: [{ asOfDate: "desc" }, { createdAt: "desc" }],
      select: { asOfDate: true, tenantId: true },
    });
    if (!newest) continue;
    assertTenant([newest], tenantId);
    const sameDate = await db.caDataUpload.findMany({
      where: {
        ...readableUploadWhere(tenantId, domain),
        tenantId,
        asOfDate: newest.asOfDate,
      },
      select: { id: true, validRows: true, tenantId: true },
    });
    assertTenant(sameDate, tenantId);
    latest.push({
      domain,
      ids: sameDate.map((u) => u.id),
      validRows: sameDate.reduce((n, u) => n + u.validRows, 0),
    });
  }
  const coverage = computeCoverage(
    CA_DOMAINS.map((domain) => {
      const u = latest.find((l) => l.domain === domain);
      return {
        domain,
        rows: u?.validRows ?? 0,
        hasUpload: !!u,
        activeRules: activeByDomain.get(domain) ?? 0,
      };
    }),
  );

  const testedUploadIds = latest
    .filter((l) => (activeByDomain.get(l.domain) ?? 0) > 0)
    .flatMap((l) => l.ids);
  const [branches, testedBranches] = await Promise.all([
    db.branch.findMany({
      where: { tenantId },
      select: { code: true, tenantId: true },
    }),
    testedUploadIds.length
      ? db.caDataRow.groupBy({
          by: ["branchCode"],
          where: {
            tenantId,
            uploadId: { in: testedUploadIds },
            branchCode: { not: null },
          },
        })
      : Promise.resolve([] as { branchCode: string | null }[]),
  ]);

  assertTenant(branches, tenantId);
  const testedCodes = new Set(
    testedBranches.map((b) => (b.branchCode ?? "").toUpperCase()),
  );
  const branchesTested = branches.filter((b) =>
    testedCodes.has(b.code.toUpperCase()),
  ).length;

  const lastRun = await db.caRuleRun.findFirst({
    where: { tenantId },
    orderBy: { startedAt: "desc" },
  });
  if (lastRun) assertTenant([lastRun], tenantId);

  return {
    statusCounts,
    openBySeverity,
    byRule,
    byBranch: byBranch.slice(0, 20),
    breaching: branchesBreaching(byBranch, EARLY_WARNING_THRESHOLD),
    trend,
    coverage,
    branchCoveragePct: coveragePct(branchesTested, branches.length),
    lastRun: lastRun
      ? {
          startedAt: lastRun.startedAt.toISOString(),
          trigger: lastRun.trigger,
          rulesEvaluated: lastRun.rulesEvaluated,
          exceptionsCreated: lastRun.exceptionsCreated,
        }
      : null,
  };
}
