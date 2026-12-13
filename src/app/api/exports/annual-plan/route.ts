import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getRequiredSession } from "@/data-access/session";
import { getAnnualPlanExport } from "@/data-access/annual-plans";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { statusWord } from "@/lib/annual-plan-state-machine";
import { fiscalYearLabel, getQuarterLabel } from "@/lib/fiscal-year";
import { riskRatingLabel } from "@/lib/ram-risk-matrix";
import { formatDate } from "@/lib/utils";
import {
  createWorkbook,
  addHeaders,
  addDataRows,
  autoFitColumns,
  mergeHeaderRows,
  toBuffer,
  formatDateIndian,
} from "@/lib/excel-export";

export const dynamic = "force-dynamic";

const COLUMNS = [
  { header: "Quarter", key: "quarter", width: 14 },
  { header: "Branch Code", key: "branchCode", width: 12 },
  { header: "Branch", key: "branchName", width: 26 },
  { header: "Planned Start", key: "plannedStart", width: 14 },
  { header: "Planned End", key: "plannedEnd", width: 14 },
  { header: "RAM Score", key: "ramScore", width: 11 },
  { header: "Risk Rating", key: "riskRating", width: 15 },
  { header: "Audit Frequency (months)", key: "auditFrequency", width: 14 },
];

const IdSchema = z.string().uuid();

/**
 * GET /api/exports/annual-plan?id=<annualPlanId>
 *
 * "Export for Board": one version's engagement schedule as XLSX — the frozen
 * snapshot for a submitted, approved or superseded version, the live
 * schedule for a draft. tenantId comes from the session; the id only picks a
 * version inside that tenant.
 *
 * Guard: audit_plan:read.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getRequiredSession();
    const { tenantId, roles } = session.user;

    if (!hasPermission(roles, "audit_plan:read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const id = IdSchema.safeParse(request.nextUrl.searchParams.get("id"));
    if (!id.success) {
      return NextResponse.json(
        { error: "Invalid annual plan ID" },
        { status: 400 },
      );
    }

    const plan = await getAnnualPlanExport(session, id.data);
    if (!plan) {
      return NextResponse.json(
        { error: "Annual plan not found" },
        { status: 404 },
      );
    }

    const tenant = await prismaForTenant(tenantId).tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });
    const tenantName = tenant?.name ?? "AEGIS Audit Platform";
    const fy = fiscalYearLabel(plan.fiscalYear);

    const resolution =
      plan.boardResolutionRef && plan.boardApprovedAt
        ? ` · Resolution ${plan.boardResolutionRef} of ${formatDate(plan.boardApprovedAt)}`
        : "";
    const source = plan.fromSnapshot ? "" : " · Draft, not yet submitted";

    const { workbook, sheet, dataStartRow } = createWorkbook({
      bankName: tenantName,
      exportType: `Annual Audit Plan FY ${fy} · v${plan.version} · ${statusWord(plan.status)}${resolution}${source}`,
      sheetName: `FY ${fy} v${plan.version}`,
    });

    const rows = plan.rows.map((row) => ({
      quarter: getQuarterLabel(row.quarter),
      branchCode: row.branchCode ?? "",
      branchName: row.branchName ?? "",
      plannedStart: formatDateIndian(row.plannedStart),
      plannedEnd: formatDateIndian(row.plannedEnd),
      ramScore: row.ramScore,
      riskRating: row.ramRating ? riskRatingLabel(row.ramRating) : "",
      auditFrequency: row.auditFrequency,
    }));

    const nextRow = addHeaders(sheet, COLUMNS, dataStartRow);
    addDataRows(sheet, rows, COLUMNS, nextRow);
    mergeHeaderRows(sheet, COLUMNS.length);
    autoFitColumns(sheet, COLUMNS);

    const buffer = await toBuffer(workbook);

    return new NextResponse(Buffer.from(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="annual-audit-plan-FY${fy}-v${plan.version}.xlsx"`,
      },
    });
  } catch (error) {
    console.error("Annual plan export error:", error);
    return NextResponse.json(
      { error: "Failed to generate the annual plan export" },
      { status: 500 },
    );
  }
}
