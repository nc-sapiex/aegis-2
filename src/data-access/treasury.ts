import "server-only";
import { prismaForTenant } from "./prisma";
import {
  DEFAULT_TREASURY_LIMITS,
  type BalanceBase,
  type LimitBasis,
  type TreasuryLimits,
} from "@/lib/treasury-engine";
import {
  normaliseChecklist,
  type CertificationStatus,
  type ChecklistEntry,
} from "@/lib/treasury-certification";

/**
 * Treasury reads (M17 + inter-bank exposure). Callers pass the session's
 * tenantId (pages: session.user.tenantId after requirePermission). Every read
 * filters on tenantId, runs through prismaForTenant (RLS), and asserts the
 * rows it got back belong to that tenant.
 */

type Decimalish = { toString(): string };

function num(value: Decimalish): number {
  return Number(value.toString());
}

function numOrNull(value: Decimalish | null): number | null {
  return value === null ? null : num(value);
}

function assertTenant(
  rows: { tenantId: string | null }[],
  tenantId: string,
): void {
  if (rows.some((r) => r.tenantId !== tenantId)) {
    throw new Error("Data isolation violation detected");
  }
}

// ─── limits and balance-sheet bases ─────────────────────────────────────────

export async function getTreasuryLimits(
  tenantId: string,
): Promise<{ limits: TreasuryLimits; configured: boolean }> {
  const row = await prismaForTenant(tenantId).treasuryLimitConfig.findFirst({
    where: { tenantId },
  });
  if (!row) return { limits: DEFAULT_TREASURY_LIMITS, configured: false };
  assertTenant([row], tenantId);
  return {
    configured: true,
    limits: {
      brokerSharePct: num(row.brokerSharePct),
      nonSlrCapPct: num(row.nonSlrCapPct),
      nonSlrMinRating: row.nonSlrMinRating,
      htmCeilingPct: num(row.htmCeilingPct),
      singleBankPct: num(row.singleBankPct),
      singleBankBasis: row.singleBankBasis as LimitBasis,
      aggregateInterbankPct: num(row.aggregateInterbankPct),
      aggregateInterbankBasis: row.aggregateInterbankBasis as LimitBasis,
      ucbToUcbPct: num(row.ucbToUcbPct),
      ucbToUcbBasis: row.ucbToUcbBasis as LimitBasis,
      weakBankProvisionPct: num(row.weakBankProvisionPct),
    },
  };
}

export type BalanceFigureRow = {
  id: string;
  asOfDate: Date;
  totalDeposits: number;
  netWorth: number;
  source: string | null;
};

export async function listBalanceFigures(
  tenantId: string,
): Promise<BalanceFigureRow[]> {
  const rows = await prismaForTenant(tenantId).treasuryBalanceFigure.findMany({
    where: { tenantId },
    orderBy: { asOfDate: "desc" },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    asOfDate: r.asOfDate,
    totalDeposits: num(r.totalDeposits),
    netWorth: num(r.netWorth),
    source: r.source,
  }));
}

/** Latest figure on or before `asOf` (figures sorted newest first). */
export function balanceBaseAsOf(
  figures: BalanceFigureRow[],
  asOf: Date,
): BalanceBase & { asOfDate: Date | null } {
  const hit = figures.find((f) => f.asOfDate.getTime() <= asOf.getTime());
  return hit
    ? {
        totalDeposits: hit.totalDeposits,
        netWorth: hit.netWorth,
        asOfDate: hit.asOfDate,
      }
    : { totalDeposits: null, netWorth: null, asOfDate: null };
}

// ─── investment register ────────────────────────────────────────────────────

export type InvestmentRow = {
  id: string;
  period: string;
  securityName: string | null;
  isin: string | null;
  securityType: string;
  classification: string;
  faceValue: number;
  bookValue: number;
  marketValue: number | null;
  holdingForm: string | null;
  rating: string | null;
  maturityDate: Date | null;
};

export async function listRegisterPeriods(tenantId: string): Promise<string[]> {
  const rows = await prismaForTenant(tenantId).investmentRecord.findMany({
    where: { tenantId },
    select: { tenantId: true, period: true },
    distinct: ["period"],
    orderBy: { period: "desc" },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => r.period);
}

export async function getInvestmentRegister(
  tenantId: string,
  period: string,
): Promise<InvestmentRow[]> {
  const rows = await prismaForTenant(tenantId).investmentRecord.findMany({
    where: { tenantId, period },
    orderBy: [{ securityType: "asc" }, { securityName: "asc" }],
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    period: r.period,
    securityName: r.securityName,
    isin: r.isin,
    securityType: r.securityType,
    classification: r.classification,
    faceValue: num(r.faceValue),
    bookValue: num(r.bookValue),
    marketValue: numOrNull(r.marketValue),
    // Rows from before the sdd wave carry the form in sglAccount.
    holdingForm: r.holdingForm ?? r.sglAccount,
    rating: r.rating,
    maturityDate: r.maturityDate,
  }));
}

// ─── brokers and deals ──────────────────────────────────────────────────────

export type ApprovedBrokerRow = {
  id: string;
  name: string;
  registrationNo: string | null;
  approvedOn: Date;
  validUntil: Date | null;
  active: boolean;
  remark: string | null;
};

export async function listApprovedBrokers(
  tenantId: string,
): Promise<ApprovedBrokerRow[]> {
  const rows = await prismaForTenant(tenantId).approvedBroker.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    registrationNo: r.registrationNo,
    approvedOn: r.approvedOn,
    validUntil: r.validUntil,
    active: r.active,
    remark: r.remark,
  }));
}

export type DealRow = {
  id: string;
  dealDate: Date;
  dealRef: string | null;
  isin: string | null;
  side: string;
  amount: number;
  brokerName: string | null;
  counterpartyType: string;
};

export async function listDealsBetween(
  tenantId: string,
  start: Date,
  end: Date,
): Promise<DealRow[]> {
  const rows = await prismaForTenant(tenantId).treasuryDeal.findMany({
    where: { tenantId, dealDate: { gte: start, lte: end } },
    orderBy: { dealDate: "desc" },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    dealDate: r.dealDate,
    dealRef: r.dealRef,
    isin: r.isin,
    side: r.side,
    amount: num(r.amount),
    brokerName: r.brokerName,
    counterpartyType: r.counterpartyType,
  }));
}

// ─── breach notes ───────────────────────────────────────────────────────────

export type BreachNoteRow = {
  id: string;
  area: string;
  subjectKey: string;
  period: string;
  reason: string;
  createdAt: Date;
};

export async function listBreachNotes(
  tenantId: string,
  area: string,
): Promise<BreachNoteRow[]> {
  const rows = await prismaForTenant(tenantId).treasuryBreachNote.findMany({
    where: { tenantId, area },
    orderBy: { createdAt: "desc" },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    area: r.area,
    subjectKey: r.subjectKey,
    period: r.period,
    reason: r.reason,
    createdAt: r.createdAt,
  }));
}

// ─── reconciliation ─────────────────────────────────────────────────────────

export type ReconciliationSummary = {
  id: string;
  period: string;
  source: string;
  statementDate: Date;
  statementFileName: string;
  matchedCount: number;
  differenceCount: number;
  registerOnlyCount: number;
  statementOnlyCount: number;
  createdAt: Date;
};

export async function listReconciliations(
  tenantId: string,
): Promise<ReconciliationSummary[]> {
  const rows = await prismaForTenant(tenantId).treasuryReconciliation.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    period: r.period,
    source: r.source,
    statementDate: r.statementDate,
    statementFileName: r.statementFileName,
    matchedCount: r.matchedCount,
    differenceCount: r.differenceCount,
    registerOnlyCount: r.registerOnlyCount,
    statementOnlyCount: r.statementOnlyCount,
    createdAt: r.createdAt,
  }));
}

export type ReconciliationDetail = ReconciliationSummary & {
  lines: {
    id: string;
    isin: string;
    registerFace: number | null;
    statementFace: number | null;
    difference: number;
    status: string;
  }[];
};

export async function getReconciliation(
  tenantId: string,
  id: string,
): Promise<ReconciliationDetail | null> {
  const db = prismaForTenant(tenantId);
  const recon = await db.treasuryReconciliation.findFirst({
    where: { tenantId, id },
  });
  if (!recon) return null;
  const lines = await db.treasuryReconciliationLine.findMany({
    where: { tenantId, reconciliationId: id },
  });
  assertTenant([recon, ...lines], tenantId);
  const order: Record<string, number> = {
    DIFFERENCE: 0,
    REGISTER_ONLY: 1,
    STATEMENT_ONLY: 2,
    MATCHED: 3,
  };
  return {
    id: recon.id,
    period: recon.period,
    source: recon.source,
    statementDate: recon.statementDate,
    statementFileName: recon.statementFileName,
    matchedCount: recon.matchedCount,
    differenceCount: recon.differenceCount,
    registerOnlyCount: recon.registerOnlyCount,
    statementOnlyCount: recon.statementOnlyCount,
    createdAt: recon.createdAt,
    lines: lines
      .map((l) => ({
        id: l.id,
        isin: l.isin,
        registerFace: numOrNull(l.registerFace),
        statementFace: numOrNull(l.statementFace),
        difference: num(l.difference),
        status: l.status,
      }))
      .sort(
        (a, b) =>
          (order[a.status] ?? 9) - (order[b.status] ?? 9) ||
          a.isin.localeCompare(b.isin),
      ),
  };
}

// ─── certification ──────────────────────────────────────────────────────────

export type CertificationRow = {
  id: string;
  period: string;
  status: CertificationStatus;
  checklist: ChecklistEntry[];
  auditorRemark: string | null;
  certifiedById: string | null;
  certifiedAt: Date | null;
  reviewRemark: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
};

function toCertification(r: {
  id: string;
  period: string;
  status: string;
  checklist: unknown;
  auditorRemark: string | null;
  certifiedById: string | null;
  certifiedAt: Date | null;
  reviewRemark: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}): CertificationRow {
  return {
    id: r.id,
    period: r.period,
    status: r.status as CertificationStatus,
    checklist: normaliseChecklist(r.checklist),
    auditorRemark: r.auditorRemark,
    certifiedById: r.certifiedById,
    certifiedAt: r.certifiedAt,
    reviewRemark: r.reviewRemark,
    reviewedById: r.reviewedById,
    reviewedAt: r.reviewedAt,
    createdAt: r.createdAt,
  };
}

export async function listCertifications(
  tenantId: string,
): Promise<CertificationRow[]> {
  const rows = await prismaForTenant(tenantId).treasuryCertification.findMany({
    where: { tenantId },
    orderBy: { period: "desc" },
  });
  assertTenant(rows, tenantId);
  return rows.map(toCertification);
}

export async function getCertification(
  tenantId: string,
  id: string,
): Promise<(CertificationRow & { people: Record<string, string> }) | null> {
  const db = prismaForTenant(tenantId);
  const row = await db.treasuryCertification.findFirst({
    where: { tenantId, id },
  });
  if (!row) return null;
  assertTenant([row], tenantId);
  const ids = [row.certifiedById, row.reviewedById].filter(
    (v): v is string => v !== null,
  );
  const users =
    ids.length > 0
      ? await db.user.findMany({
          where: { tenantId, id: { in: ids } },
          select: { id: true, name: true, tenantId: true },
        })
      : [];
  assertTenant(users, tenantId);
  return {
    ...toCertification(row),
    people: Object.fromEntries(users.map((u) => [u.id, u.name])),
  };
}

// ─── inter-bank exposure ────────────────────────────────────────────────────

export type CounterpartyRow = {
  id: string;
  name: string;
  bankType: string;
  underRbiDirections: boolean;
  active: boolean;
};

export async function listCounterparties(
  tenantId: string,
): Promise<CounterpartyRow[]> {
  const rows = await prismaForTenant(tenantId).interbankCounterparty.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    bankType: r.bankType,
    underRbiDirections: r.underRbiDirections,
    active: r.active,
  }));
}

export async function listExposureDates(tenantId: string): Promise<Date[]> {
  const rows = await prismaForTenant(tenantId).interbankExposure.findMany({
    where: { tenantId },
    select: { tenantId: true, asOfDate: true },
    distinct: ["asOfDate"],
    orderBy: { asOfDate: "desc" },
    take: 24,
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => r.asOfDate);
}

export type ExposureRow = {
  id: string;
  counterpartyId: string;
  counterpartyName: string;
  bankType: string;
  underRbiDirections: boolean;
  asOfDate: Date;
  exposureType: string;
  amount: number;
  provisionHeld: number;
};

export async function listExposuresAsOf(
  tenantId: string,
  asOfDate: Date,
): Promise<ExposureRow[]> {
  const rows = await prismaForTenant(tenantId).interbankExposure.findMany({
    where: { tenantId, asOfDate },
    include: {
      counterparty: {
        select: {
          tenantId: true,
          name: true,
          bankType: true,
          underRbiDirections: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  assertTenant(rows, tenantId);
  assertTenant(
    rows.map((r) => r.counterparty),
    tenantId,
  );
  return rows.map((r) => ({
    id: r.id,
    counterpartyId: r.counterpartyId,
    counterpartyName: r.counterparty.name,
    bankType: r.counterparty.bankType,
    underRbiDirections: r.counterparty.underRbiDirections,
    asOfDate: r.asOfDate,
    exposureType: r.exposureType,
    amount: num(r.amount),
    provisionHeld: num(r.provisionHeld),
  }));
}
