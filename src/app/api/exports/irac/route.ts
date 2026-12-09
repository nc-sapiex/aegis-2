import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import {
  getBranchNameMap,
  getIracRun,
  listIracRunExceptions,
} from "@/data-access/irac";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  IRAC_CLASS_LABEL,
  IRAC_DEVIATION_LABEL,
  formatIsoDate,
} from "@/lib/irac-engine";
import {
  createWorkbook,
  addHeaders,
  addDataRows,
  applySeverityColor,
  autoFitColumns,
  mergeHeaderRows,
  toBuffer,
} from "@/lib/excel-export";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const DEVIATION_COLUMNS = [
  { header: "Branch code", key: "branchCode", width: 12 },
  { header: "Branch", key: "branchName", width: 22 },
  { header: "Account", key: "accountNo", width: 16 },
  { header: "Deviation", key: "type", width: 24 },
  { header: "Severity", key: "severity", width: 10 },
  { header: "Bank class", key: "bankClass", width: 14 },
  { header: "IRAC class", key: "computedClass", width: 14 },
  { header: "DPD", key: "dpd", width: 8 },
  { header: "NPA date", key: "npaDate", width: 13 },
  { header: "Provision held (₹)", key: "bankProvision", width: 16 },
  { header: "Provision required (₹)", key: "computedProvision", width: 18 },
  { header: "Shortfall (₹)", key: "amount", width: 14 },
  { header: "Detail", key: "detail", width: 60 },
];

const BRANCH_COLUMNS = [
  { header: "Branch code", key: "branchCode", width: 12 },
  { header: "Branch", key: "branchName", width: 22 },
  { header: "Accounts", key: "accounts", width: 10 },
  { header: "Outstanding (₹)", key: "outstanding", width: 18 },
  { header: "NPA per bank", key: "bankNpaAccounts", width: 12 },
  { header: "NPA per IRAC", key: "computedNpaAccounts", width: 12 },
  { header: "Class mismatches", key: "classificationMismatches", width: 14 },
  { header: "Provision shortfall (₹)", key: "provisionShortfall", width: 20 },
  { header: "Exceptions", key: "exceptions", width: 10 },
];

/**
 * GET /api/exports/irac?runId=<uuid> — a run's deviations as XLSX: one sheet
 * of exceptions, one branch-wise summary, one run log (hashes and parameter
 * version) for the examiner.
 */
export async function GET(request: NextRequest) {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "irac:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.irac))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const runId = z
    .string()
    .uuid()
    .safeParse(request.nextUrl.searchParams.get("runId"));
  if (!runId.success) {
    return NextResponse.json({ error: "Invalid run" }, { status: 400 });
  }

  try {
    const run = await getIracRun(tenantId, runId.data);
    if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const [exceptions, branches, tenant] = await Promise.all([
      listIracRunExceptions(tenantId, run.id),
      getBranchNameMap(tenantId),
      prismaForTenant(tenantId).tenant.findFirst({
        where: { id: tenantId },
        select: { name: true },
      }),
    ]);
    const branch = (id: string) =>
      branches.get(id) ?? { code: "—", name: "Unknown branch" };

    const { workbook, sheet, dataStartRow } = createWorkbook({
      bankName: tenant?.name ?? "AEGIS Audit Platform",
      exportType: `IRAC deviations as on ${formatIsoDate(run.asOnDate)}`,
      sheetName: "Deviations",
    });
    const rows = exceptions.map((e) => ({
      branchCode: branch(e.branchId).code,
      branchName: branch(e.branchId).name,
      accountNo: e.accountNo,
      type: IRAC_DEVIATION_LABEL[e.type],
      severity: e.severity,
      bankClass: IRAC_CLASS_LABEL[e.bankClassification],
      computedClass: IRAC_CLASS_LABEL[e.computedClassification],
      dpd: e.dpd,
      npaDate: e.npaDate ? formatIsoDate(e.npaDate) : "",
      bankProvision: e.bankProvision,
      computedProvision: e.computedProvision,
      amount: e.amount,
      detail: e.detail,
    }));
    const first = addHeaders(sheet, DEVIATION_COLUMNS, dataStartRow);
    addDataRows(sheet, rows, DEVIATION_COLUMNS, first);
    rows.forEach((r, i) =>
      applySeverityColor(sheet.getRow(first + i).getCell(5), r.severity),
    );
    mergeHeaderRows(sheet, DEVIATION_COLUMNS.length);
    autoFitColumns(sheet, DEVIATION_COLUMNS);

    const branchSheet = workbook.addWorksheet("Branch summary");
    const bFirst = addHeaders(branchSheet, BRANCH_COLUMNS, 1);
    addDataRows(
      branchSheet,
      run.summary.byBranch.map((b) => ({
        ...b,
        branchCode: branch(b.branchId).code,
        branchName: branch(b.branchId).name,
      })),
      BRANCH_COLUMNS,
      bFirst,
    );

    const logSheet = workbook.addWorksheet("Run log");
    const logRows: [string, string | number][] = [
      ["Run", run.id],
      ["As on", formatIsoDate(run.asOnDate)],
      ["Completed", run.completedAt.toISOString()],
      ["Run by", run.runBy],
      ["Import file", run.fileName],
      ["File sha256", run.fileHash],
      ["Rows rejected at import", run.importRejectedRows],
      [
        "Parameter version",
        run.parameterVersion === 0
          ? "0 (shipped defaults, not confirmed by the bank)"
          : run.parameterVersion,
      ],
      ["Inputs sha256", run.inputsHash],
      ["Outputs sha256", run.outputsHash],
      ["Accounts", run.accountCount],
      ["Exceptions", run.exceptionCount],
      ["Provision required (₹)", run.summary.requiredProvision],
      ["Provision held (₹)", run.summary.bankProvision],
      ["Provision shortfall (₹)", run.summary.provisionShortfall],
    ];
    logRows.forEach(([k, v], i) => {
      const row = logSheet.getRow(i + 1);
      row.getCell(1).value = k;
      row.getCell(1).font = { bold: true };
      row.getCell(2).value = v;
    });
    logSheet.getColumn(1).width = 26;
    logSheet.getColumn(2).width = 70;

    const buffer = await toBuffer(workbook);
    return new NextResponse(Buffer.from(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="irac-deviations-${run.asOnDate}.xlsx"`,
      },
    });
  } catch (error) {
    logger.error(
      { error, action: "irac_export", tenantId },
      "IRAC export failed",
    );
    return NextResponse.json(
      { error: "Failed to generate the IRAC export" },
      { status: 500 },
    );
  }
}
