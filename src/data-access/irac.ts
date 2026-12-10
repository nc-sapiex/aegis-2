import "server-only";

import { prismaForTenant } from "./prisma";
import {
  currentIracParameters,
  readIracParameterVersions,
  type CurrentIracParameters,
  type IracParameterVersion,
} from "@/lib/irac-parameters";
import type {
  IracAssetClass,
  IracDeviationType,
  IracLoanInput,
  IracRunSummary,
} from "@/lib/irac-engine";

/**
 * M16 IRAC reads. Every query is scoped by tenantId, and every row returned
 * is checked against it (step-4 assertion) before it leaves this module.
 *
 * There is deliberately no update or delete here for IracRun, IracPosition,
 * IracException, IracImport or IracLoanRecord: a completed run is an
 * immutable log (SDD NFR, p.72). src/lib/__tests__/irac-immutability.test.ts
 * fails the build if a write verb on those models appears anywhere in src.
 */

function assertTenant<T extends { tenantId: string }>(
  rows: T[],
  tenantId: string,
): T[] {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
  return rows;
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

// ─── Parameters ─────────────────────────────────────────────────────────────

export async function getIracParameterState(tenantId: string): Promise<{
  current: CurrentIracParameters;
  versions: IracParameterVersion[];
}> {
  const tenant = await prismaForTenant(tenantId).tenant.findFirst({
    where: { id: tenantId },
    select: { id: true, settings: true },
  });
  if (tenant && tenant.id !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  const settings = tenant?.settings ?? null;
  return {
    current: currentIracParameters(settings),
    versions: readIracParameterVersions(settings),
  };
}

// ─── Lookups ────────────────────────────────────────────────────────────────

export async function getBranchNameMap(
  tenantId: string,
): Promise<Map<string, { code: string; name: string }>> {
  const branches = await prismaForTenant(tenantId).branch.findMany({
    where: { tenantId },
    select: { id: true, tenantId: true, code: true, name: true },
  });
  assertTenant(branches, tenantId);
  return new Map(branches.map((b) => [b.id, { code: b.code, name: b.name }]));
}

/** Branch code → id, for resolving a CBS file's branch column. */
export async function getBranchIdsByCode(
  tenantId: string,
): Promise<Map<string, string>> {
  const branches = await prismaForTenant(tenantId).branch.findMany({
    where: { tenantId },
    select: { id: true, tenantId: true, code: true },
  });
  assertTenant(branches, tenantId);
  return new Map(branches.map((b) => [b.code.trim().toUpperCase(), b.id]));
}

async function userNameMap(
  tenantId: string,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const users = await prismaForTenant(tenantId).user.findMany({
    where: { tenantId, id: { in: [...new Set(ids)] } },
    select: { id: true, tenantId: true, name: true },
  });
  for (const u of users) {
    if (u.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
  return new Map(users.map((u) => [u.id, u.name ?? "Unknown user"]));
}

// ─── Imports ────────────────────────────────────────────────────────────────

export interface IracImportRow {
  id: string;
  asOnDate: string;
  fileName: string;
  fileHash: string;
  totalRows: number;
  acceptedRows: number;
  rejectedRows: number;
  uploadedBy: string;
  createdAt: Date;
  runCount: number;
}

export async function listIracImports(
  tenantId: string,
  take = 20,
): Promise<IracImportRow[]> {
  const rows = await prismaForTenant(tenantId).iracImport.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      tenantId: true,
      asOnDate: true,
      fileName: true,
      fileHash: true,
      totalRows: true,
      acceptedRows: true,
      rejectedRows: true,
      uploadedById: true,
      createdAt: true,
      _count: { select: { runs: true } },
    },
  });
  assertTenant(rows, tenantId);
  const names = await userNameMap(
    tenantId,
    rows.map((r) => r.uploadedById),
  );
  return rows.map((r) => ({
    id: r.id,
    asOnDate: isoDate(r.asOnDate),
    fileName: r.fileName,
    fileHash: r.fileHash,
    totalRows: r.totalRows,
    acceptedRows: r.acceptedRows,
    rejectedRows: r.rejectedRows,
    uploadedBy: names.get(r.uploadedById) ?? "Unknown user",
    createdAt: r.createdAt,
    runCount: r._count.runs,
  }));
}

/** An import's rows as engine input. Null when the import is not this tenant's. */
export async function getIracImportForRun(
  tenantId: string,
  importId: string,
): Promise<{ asOnDate: string; loans: IracLoanInput[] } | null> {
  const db = prismaForTenant(tenantId);
  const imp = await db.iracImport.findFirst({
    where: { tenantId, id: importId },
    select: { id: true, tenantId: true, asOnDate: true },
  });
  if (!imp) return null;
  if (imp.tenantId !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  const records = await db.iracLoanRecord.findMany({
    where: { tenantId, importId },
    orderBy: { accountNo: "asc" },
  });
  assertTenant(records, tenantId);
  return {
    asOnDate: isoDate(imp.asOnDate),
    loans: records.map((r) => ({
      recordId: r.id,
      branchId: r.branchId,
      accountNo: r.accountNo,
      facilityType: r.facilityType,
      sector: r.sector,
      outstanding: Number(r.outstanding),
      overdueSince: r.overdueSince ? isoDate(r.overdueSince) : null,
      dpd: r.dpd,
      securityValue: Number(r.securityValue),
      bankClassification: r.bankClassification,
      bankProvision: Number(r.bankProvision),
    })),
  };
}

export async function getIracImportErrors(
  tenantId: string,
  importId: string,
): Promise<{ rowNumber: number; field: string; message: string }[]> {
  const imp = await prismaForTenant(tenantId).iracImport.findFirst({
    where: { tenantId, id: importId },
    select: { tenantId: true, validationErrors: true },
  });
  if (!imp) return [];
  if (imp.tenantId !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  return Array.isArray(imp.validationErrors)
    ? (imp.validationErrors as {
        rowNumber: number;
        field: string;
        message: string;
      }[])
    : [];
}

// ─── Runs ───────────────────────────────────────────────────────────────────

export interface IracRunListRow {
  id: string;
  asOnDate: string;
  fileName: string;
  parameterVersion: number;
  accountCount: number;
  exceptionCount: number;
  runBy: string;
  completedAt: Date;
}

export async function listIracRuns(
  tenantId: string,
  take = 20,
): Promise<IracRunListRow[]> {
  const rows = await prismaForTenant(tenantId).iracRun.findMany({
    where: { tenantId },
    orderBy: { completedAt: "desc" },
    take,
    select: {
      id: true,
      tenantId: true,
      asOnDate: true,
      parameterVersion: true,
      accountCount: true,
      exceptionCount: true,
      runById: true,
      completedAt: true,
      import: { select: { fileName: true } },
    },
  });
  assertTenant(rows, tenantId);
  const names = await userNameMap(
    tenantId,
    rows.map((r) => r.runById),
  );
  return rows.map((r) => ({
    id: r.id,
    asOnDate: isoDate(r.asOnDate),
    fileName: r.import.fileName,
    parameterVersion: r.parameterVersion,
    accountCount: r.accountCount,
    exceptionCount: r.exceptionCount,
    runBy: names.get(r.runById) ?? "Unknown user",
    completedAt: r.completedAt,
  }));
}

export interface IracRunDetail {
  id: string;
  importId: string;
  asOnDate: string;
  fileName: string;
  fileHash: string;
  importRejectedRows: number;
  parameterVersion: number;
  parametersSnapshot: unknown;
  inputsHash: string;
  outputsHash: string;
  summary: IracRunSummary;
  accountCount: number;
  exceptionCount: number;
  runBy: string;
  completedAt: Date;
}

export async function getIracRun(
  tenantId: string,
  runId: string,
): Promise<IracRunDetail | null> {
  const run = await prismaForTenant(tenantId).iracRun.findFirst({
    where: { tenantId, id: runId },
    include: {
      import: {
        select: { fileName: true, fileHash: true, rejectedRows: true },
      },
    },
  });
  if (!run) return null;
  if (run.tenantId !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  const names = await userNameMap(tenantId, [run.runById]);
  return {
    id: run.id,
    importId: run.importId,
    asOnDate: isoDate(run.asOnDate),
    fileName: run.import.fileName,
    fileHash: run.import.fileHash,
    importRejectedRows: run.import.rejectedRows,
    parameterVersion: run.parameterVersion,
    parametersSnapshot: run.parametersSnapshot,
    inputsHash: run.inputsHash,
    outputsHash: run.outputsHash,
    summary: run.outputsSummary as unknown as IracRunSummary,
    accountCount: run.accountCount,
    exceptionCount: run.exceptionCount,
    runBy: names.get(run.runById) ?? "Unknown user",
    completedAt: run.completedAt,
  };
}

export async function getLatestIracRunId(
  tenantId: string,
): Promise<string | null> {
  const run = await prismaForTenant(tenantId).iracRun.findFirst({
    where: { tenantId },
    orderBy: { completedAt: "desc" },
    select: { id: true, tenantId: true },
  });
  if (run && run.tenantId !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  return run?.id ?? null;
}

// ─── Exceptions ─────────────────────────────────────────────────────────────

export interface IracExceptionRow {
  id: string;
  branchId: string;
  accountNo: string;
  type: IracDeviationType;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  amount: number;
  detail: string;
  dpd: number;
  npaDate: string | null;
  bankClassification: IracAssetClass;
  computedClassification: IracAssetClass;
  bankProvision: number;
  computedProvision: number;
}

export async function listIracRunExceptions(
  tenantId: string,
  runId: string,
  filter: { branchId?: string; type?: IracDeviationType } = {},
): Promise<IracExceptionRow[]> {
  const rows = await prismaForTenant(tenantId).iracException.findMany({
    where: {
      tenantId,
      runId,
      ...(filter.branchId ? { branchId: filter.branchId } : {}),
      ...(filter.type ? { type: filter.type } : {}),
    },
    orderBy: [{ branchId: "asc" }, { accountNo: "asc" }, { type: "asc" }],
    include: {
      position: {
        select: {
          dpd: true,
          npaDate: true,
          bankClassification: true,
          computedClassification: true,
          bankProvision: true,
          computedProvision: true,
        },
      },
    },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    id: r.id,
    branchId: r.branchId,
    accountNo: r.accountNo,
    type: r.type,
    severity: r.severity,
    amount: Number(r.amount),
    detail: r.detail,
    dpd: r.position.dpd,
    npaDate: r.position.npaDate ? isoDate(r.position.npaDate) : null,
    bankClassification: r.position.bankClassification,
    computedClassification: r.position.computedClassification,
    bankProvision: Number(r.position.bankProvision),
    computedProvision: Number(r.position.computedProvision),
  }));
}
