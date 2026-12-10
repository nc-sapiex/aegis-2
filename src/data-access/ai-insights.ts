import "server-only";
import { prismaForTenant } from "./prisma";
import {
  quarterKey,
  quarterStart,
  trailingQuarterKeys,
  type BranchFeatureRow,
  type MetricSeries,
} from "@/lib/anomaly-engine";
import type { BranchRiskFeatures } from "@/lib/branch-risk-engine";
import type { PastObservation } from "@/lib/smart-suggestion-engine";

/**
 * Data access for M11 AI & Advanced Analytics (SDD p.48). Read-only: every
 * figure is computed on read from existing tables by the pure engines in
 * src/lib; nothing is persisted, so there is nothing to audit.
 *
 * Callers pass the session's tenantId (never a request value) and the
 * "as of" instant, so the pure engines stay free of the clock.
 */

const QUARTERS = 8;

/** Step-4 assertion: every returned row belongs to the session's tenant. */
function assertTenant(rows: readonly { tenantId: string }[], tenantId: string) {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
}

const CLOSED_COMPLIANCE = ["CLOSED", "COMPLIANT"] as const;

// ─── Observation corpus (similarity + themes) ──────────────────────────────

/**
 * Past observations for similarity search and theme mining: everything
 * beyond DRAFT, newest first, capped. Observations created on or after
 * `recentSince` are marked `recent` (the latest audit cycle).
 */
export async function getObservationCorpus(
  tenantId: string,
  options: { recentSince: Date; limit?: number },
): Promise<PastObservation[]> {
  const db = prismaForTenant(tenantId);
  const rows = await db.observation.findMany({
    where: { tenantId, status: { not: "DRAFT" } },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: options.limit ?? 1500,
    select: {
      id: true,
      tenantId: true,
      title: true,
      description: true,
      recommendation: true,
      severity: true,
      status: true,
      branchId: true,
      createdAt: true,
      branch: { select: { name: true } },
      rbiCirculars: {
        select: {
          rbiCircular: {
            select: { id: true, circularNumber: true, title: true, url: true },
          },
        },
      },
    },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    recommendation: r.recommendation,
    severity: r.severity,
    status: r.status,
    branchId: r.branchId,
    branchName: r.branch?.name ?? null,
    createdAt: r.createdAt.toISOString(),
    circulars: r.rbiCirculars.map((c) => c.rbiCircular),
    recent: r.createdAt >= options.recentSince,
  }));
}

// ─── Anomaly inputs ─────────────────────────────────────────────────────────

export const ANOMALY_FEATURE_LABELS: Record<string, string> = {
  observations: "Observations (last 4 quarters)",
  highCritical: "High/critical observations (last 4 quarters)",
  overdue: "Compliance items overdue now",
  cashDifference: "Largest cash difference (last 4 quarters)",
  ramComposite: "Latest RAM composite",
};

export interface AnomalyInputs {
  series: MetricSeries[];
  features: BranchFeatureRow[];
}

export async function getAnomalyInputs(
  tenantId: string,
  asOf: Date,
): Promise<AnomalyInputs> {
  const db = prismaForTenant(tenantId);
  const since = quarterStart(asOf, QUARTERS - 1);
  const keys = trailingQuarterKeys(asOf, QUARTERS);
  const lastFour = new Set(keys.slice(-4));

  const [branches, observations, compliance, cashChecks, ramAssessments] =
    await Promise.all([
      db.branch.findMany({
        where: { tenantId },
        select: { id: true, tenantId: true, name: true },
        orderBy: { name: "asc" },
      }),
      db.observation.findMany({
        where: { tenantId, branchId: { not: null }, createdAt: { gte: since } },
        select: {
          tenantId: true,
          branchId: true,
          severity: true,
          createdAt: true,
        },
      }),
      db.complianceItem.findMany({
        where: { tenantId, branchId: { not: null }, dueDate: { gte: since } },
        select: {
          tenantId: true,
          branchId: true,
          dueDate: true,
          closedAt: true,
          status: true,
        },
      }),
      db.cashCheck.findMany({
        where: { tenantId, createdAt: { gte: since } },
        select: {
          tenantId: true,
          difference: true,
          createdAt: true,
          engagement: { select: { branchId: true } },
        },
      }),
      db.ramAssessment.findMany({
        where: { tenantId, compositeScore: { not: null } },
        select: {
          tenantId: true,
          branchId: true,
          assessmentYear: true,
          compositeScore: true,
          scores: {
            select: {
              score: true,
              paramConfig: { select: { code: true, name: true } },
            },
          },
        },
      }),
    ]);
  assertTenant(branches, tenantId);
  assertTenant(observations, tenantId);
  assertTenant(compliance, tenantId);
  assertTenant(cashChecks, tenantId);
  assertTenant(ramAssessments, tenantId);

  const zeroCounts = () => new Map(keys.map((k) => [k, 0]));
  const totals = new Map<string, Map<string, number>>();
  const highs = new Map<string, Map<string, number>>();
  const overdue = new Map<string, Map<string, number>>();
  const overdueNow = new Map<string, number>();
  const cash = new Map<string, Map<string, number>>();
  for (const b of branches) {
    totals.set(b.id, zeroCounts());
    highs.set(b.id, zeroCounts());
    overdue.set(b.id, zeroCounts());
  }
  const bump = (m: Map<string, Map<string, number>>, b: string, k: string) => {
    const series = m.get(b);
    if (series?.has(k)) series.set(k, series.get(k)! + 1);
  };

  for (const o of observations) {
    const k = quarterKey(o.createdAt);
    bump(totals, o.branchId!, k);
    if (o.severity === "HIGH" || o.severity === "CRITICAL") {
      bump(highs, o.branchId!, k);
    }
  }

  for (const c of compliance) {
    if (c.dueDate >= asOf) continue; // not yet due
    const closedLate = c.closedAt !== null && c.closedAt > c.dueDate;
    const stillOpen =
      c.closedAt === null &&
      !(CLOSED_COMPLIANCE as readonly string[]).includes(c.status);
    if (closedLate || stillOpen)
      bump(overdue, c.branchId!, quarterKey(c.dueDate));
    if (stillOpen) {
      overdueNow.set(c.branchId!, (overdueNow.get(c.branchId!) ?? 0) + 1);
    }
  }

  for (const c of cashChecks) {
    const branchId = c.engagement.branchId;
    if (!branchId) continue;
    const k = quarterKey(c.createdAt);
    const value = Math.abs(Number(c.difference));
    const series = cash.get(branchId) ?? new Map<string, number>();
    series.set(k, Math.max(series.get(k) ?? 0, value));
    cash.set(branchId, series);
  }

  const ramParams = new Map<
    string,
    { name: string; points: Map<string, number> }
  >(); // key `${branchId}|${code}`
  const latestRam = new Map<string, { year: string; score: number }>();
  for (const a of ramAssessments) {
    const composite = Number(a.compositeScore);
    const prev = latestRam.get(a.branchId);
    if (!prev || a.assessmentYear > prev.year) {
      latestRam.set(a.branchId, { year: a.assessmentYear, score: composite });
    }
    for (const s of a.scores) {
      const key = `${a.branchId}|${s.paramConfig.code}`;
      const entry = ramParams.get(key) ?? {
        name: `${s.paramConfig.code} ${s.paramConfig.name}`,
        points: new Map<string, number>(),
      };
      entry.points.set(a.assessmentYear, Number(s.score));
      ramParams.set(key, entry);
    }
  }

  const names = new Map(branches.map((b) => [b.id, b.name]));
  const toPoints = (m: Map<string, number>) =>
    Array.from(m.entries()).map(([period, value]) => ({ period, value }));

  const series: MetricSeries[] = [];
  const features: BranchFeatureRow[] = [];
  for (const b of branches) {
    series.push(
      {
        branchId: b.id,
        branchName: b.name,
        metric: "observations_total",
        points: toPoints(totals.get(b.id)!),
      },
      {
        branchId: b.id,
        branchName: b.name,
        metric: "observations_high_critical",
        points: toPoints(highs.get(b.id)!),
      },
      {
        branchId: b.id,
        branchName: b.name,
        metric: "compliance_overdue",
        points: toPoints(overdue.get(b.id)!),
      },
    );
    const cashSeries = cash.get(b.id);
    if (cashSeries) {
      series.push({
        branchId: b.id,
        branchName: b.name,
        metric: "cash_difference",
        points: toPoints(cashSeries),
      });
    }

    const sumLastFour = (m: Map<string, number>) =>
      Array.from(m.entries())
        .filter(([k]) => lastFour.has(k))
        .reduce((s, [, v]) => s + v, 0);
    const maxLastFour = (m: Map<string, number> | undefined) =>
      m
        ? Math.max(
            0,
            ...Array.from(m.entries())
              .filter(([k]) => lastFour.has(k))
              .map(([, v]) => v),
          )
        : 0;
    features.push({
      branchId: b.id,
      branchName: b.name,
      features: {
        observations: sumLastFour(totals.get(b.id)!),
        highCritical: sumLastFour(highs.get(b.id)!),
        overdue: overdueNow.get(b.id) ?? 0,
        cashDifference: maxLastFour(cash.get(b.id)),
        ramComposite: latestRam.get(b.id)?.score ?? 0,
      },
    });
  }

  for (const [key, entry] of ramParams) {
    const [branchId, code] = key.split("|");
    const branchName = names.get(branchId);
    if (!branchName) continue;
    series.push({
      branchId,
      branchName,
      metric: "ram_parameter",
      subKey: code,
      subLabel: entry.name,
      points: toPoints(entry.points),
    });
  }

  return { series, features };
}

// ─── Branch-risk features ───────────────────────────────────────────────────

/**
 * Per-branch inputs for the predictive score: latest rating (frozen RBIA
 * score, else the branch's cached last rating), repeat findings over the
 * last two years, compliance items open past due, latest RAM composite.
 */
export async function getBranchRiskFeatures(
  tenantId: string,
  asOf: Date,
): Promise<BranchRiskFeatures[]> {
  const db = prismaForTenant(tenantId);
  const twoYearsAgo = new Date(asOf);
  twoYearsAgo.setUTCFullYear(twoYearsAgo.getUTCFullYear() - 2);

  const [branches, scores, repeats, overdue, ram] = await Promise.all([
    db.branch.findMany({
      where: { tenantId },
      select: {
        id: true,
        tenantId: true,
        name: true,
        lastAuditRating: true,
        ramScore: true,
      },
      orderBy: { name: "asc" },
    }),
    db.branchRbiaScore.findMany({
      where: { tenantId, frozenAt: { not: null } },
      select: {
        tenantId: true,
        branchId: true,
        ratingBand: true,
        frozenAt: true,
      },
      orderBy: { frozenAt: "desc" },
    }),
    db.observation.groupBy({
      by: ["branchId"],
      where: {
        tenantId,
        branchId: { not: null },
        repeatOfId: { not: null },
        createdAt: { gte: twoYearsAgo },
      },
      _count: { _all: true },
    }),
    db.complianceItem.groupBy({
      by: ["branchId"],
      where: {
        tenantId,
        branchId: { not: null },
        closedAt: null,
        status: { notIn: [...CLOSED_COMPLIANCE] },
        dueDate: { lt: asOf },
      },
      _count: { _all: true },
    }),
    db.ramAssessment.findMany({
      where: { tenantId, compositeScore: { not: null } },
      select: {
        tenantId: true,
        branchId: true,
        assessmentYear: true,
        compositeScore: true,
      },
      orderBy: { assessmentYear: "desc" },
    }),
  ]);
  assertTenant(branches, tenantId);
  assertTenant(scores, tenantId);
  assertTenant(ram, tenantId);

  const latestRating = new Map<string, string>();
  for (const s of scores) {
    if (!latestRating.has(s.branchId))
      latestRating.set(s.branchId, s.ratingBand);
  }
  const latestRam = new Map<string, number>();
  for (const r of ram) {
    if (!latestRam.has(r.branchId)) {
      latestRam.set(r.branchId, Number(r.compositeScore));
    }
  }
  const repeatCount = new Map(
    repeats.map((r) => [r.branchId as string, r._count._all]),
  );
  const overdueCount = new Map(
    overdue.map((r) => [r.branchId as string, r._count._all]),
  );

  return branches.map((b) => ({
    branchId: b.id,
    branchName: b.name,
    priorRating: latestRating.get(b.id) ?? b.lastAuditRating ?? null,
    repeatFindings: repeatCount.get(b.id) ?? 0,
    overdueCompliance: overdueCount.get(b.id) ?? 0,
    ramComposite:
      latestRam.get(b.id) ?? (b.ramScore !== null ? Number(b.ramScore) : null),
  }));
}
