import { NextResponse } from "next/server";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { getQaCycleDetail, loadIaKpiInputs } from "@/data-access/quality";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { computeIaKpis } from "@/lib/ia-kpi-engine";
import {
  QA_ACTION_STATUS_LABELS,
  QA_RATING_LABELS,
  isQaRating,
} from "@/lib/qa-assessment-engine";
import {
  addDataRows,
  addHeaders,
  autoFitColumns,
  createWorkbook,
  formatDateIndian,
  mergeHeaderRows,
  toBuffer,
} from "@/lib/excel-export";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUMMARY_COLUMNS = [
  { header: "Standard", key: "group", width: 40 },
  { header: "Criteria", key: "total", width: 10 },
  { header: "Generally conforms", key: "conforms", width: 18 },
  { header: "Partially conforms", key: "partial", width: 18 },
  { header: "Does not conform", key: "dnc", width: 18 },
  { header: "Not applicable", key: "na", width: 15 },
  { header: "Conforming %", key: "pct", width: 14 },
];

const CRITERIA_COLUMNS = [
  { header: "Code", key: "code", width: 14 },
  { header: "Standard", key: "group", width: 30 },
  { header: "Criterion", key: "text", width: 70 },
  { header: "Rating", key: "rating", width: 20 },
  { header: "Evidence", key: "evidence", width: 50 },
  { header: "Remarks", key: "remarks", width: 50 },
  { header: "Rated by", key: "ratedBy", width: 20 },
  { header: "Rated on", key: "ratedAt", width: 12 },
];

const ACTION_COLUMNS = [
  { header: "Criterion", key: "code", width: 14 },
  { header: "Action", key: "title", width: 50 },
  { header: "Owner", key: "owner", width: 20 },
  { header: "Target date", key: "target", width: 12 },
  { header: "Status", key: "status", width: 14 },
  { header: "Closure note", key: "note", width: 50 },
];

const KPI_COLUMNS = [
  { header: "Measure", key: "label", width: 32 },
  { header: "Definition", key: "definition", width: 60 },
  { header: "Value", key: "value", width: 12 },
  { header: "Target", key: "target", width: 14 },
  { header: "Basis", key: "basis", width: 16 },
];

/**
 * QA pack for a cycle (SDD M13 "External QA support"): conformance by
 * standard, every criterion with evidence and remarks, improvement actions,
 * and the fiscal year's audit-function KPIs. Readers with qa_assessment:read.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ cycleId: string }> },
) {
  try {
    const session = await getRequiredSession();
    if (!hasPermission(session.user.roles, "qa_assessment:read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { tenantId } = session.user;
    if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.quality))) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { cycleId } = await params;
    if (!UUID.test(cycleId)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const asOf = new Date();
    const cycle = await getQaCycleDetail(tenantId, cycleId, asOf);
    if (!cycle) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const kpis = computeIaKpis(
      await loadIaKpiInputs(tenantId, cycle.fiscalYear, asOf),
    );
    const tenant = await prismaForTenant(tenantId).tenant.findFirst({
      where: { id: tenantId },
      select: { name: true },
    });

    const { workbook, sheet, dataStartRow } = createWorkbook({
      bankName: tenant?.name ?? "AEGIS Audit Platform",
      exportType: `QA pack: ${cycle.title}`,
      sheetName: "Summary",
    });

    const opinion = isQaRating(cycle.overallRating)
      ? QA_RATING_LABELS[cycle.overallRating]
      : cycle.summary.overall
        ? `${QA_RATING_LABELS[cycle.summary.overall]} (provisional)`
        : "Not yet determined";
    sheet.getRow(dataStartRow).getCell(1).value =
      `Overall conformance: ${opinion}`;
    sheet.getRow(dataStartRow).getCell(1).font = { bold: true };
    if (cycle.externalAssessor) {
      sheet.getRow(dataStartRow + 1).getCell(1).value =
        `External assessor: ${cycle.externalAssessor}`;
    }
    const titles = new Map(
      cycle.criteria.map((c) => [c.groupCode, c.groupTitle]),
    );
    const summaryStart = addHeaders(sheet, SUMMARY_COLUMNS, dataStartRow + 3);
    addDataRows(
      sheet,
      cycle.summary.groups.map((g) => ({
        group: titles.get(g.groupCode) ?? g.groupCode,
        total: g.total,
        conforms: g.conforms,
        partial: g.partial,
        dnc: g.doesNotConform,
        na: g.notApplicable,
        pct: g.conformancePct ?? "",
      })),
      SUMMARY_COLUMNS,
      summaryStart,
    );
    mergeHeaderRows(sheet, SUMMARY_COLUMNS.length);
    autoFitColumns(sheet, SUMMARY_COLUMNS);

    const criteriaSheet = workbook.addWorksheet("Criteria");
    addDataRows(
      criteriaSheet,
      cycle.criteria.map((c) => ({
        code: c.criterionCode,
        group: c.groupTitle,
        text: c.text,
        rating: c.rating ? QA_RATING_LABELS[c.rating] : "Unrated",
        evidence: c.evidence ?? "",
        remarks: c.remarks ?? "",
        ratedBy: c.ratedByName ?? "",
        ratedAt: formatDateIndian(c.ratedAt),
      })),
      CRITERIA_COLUMNS,
      addHeaders(criteriaSheet, CRITERIA_COLUMNS, 1),
    );

    const actionSheet = workbook.addWorksheet("Gaps and actions");
    addDataRows(
      actionSheet,
      cycle.actions.map((a) => ({
        code: a.criterionCode ?? "",
        title: a.title,
        owner: a.ownerName,
        target: formatDateIndian(a.targetDate),
        status: QA_ACTION_STATUS_LABELS[a.status],
        note: a.closureNote ?? "",
      })),
      ACTION_COLUMNS,
      addHeaders(actionSheet, ACTION_COLUMNS, 1),
    );

    const kpiSheet = workbook.addWorksheet("IA KPIs");
    addDataRows(
      kpiSheet,
      kpis.map((k) => ({
        label: k.label,
        definition: k.definition,
        value:
          k.value === null
            ? "No data"
            : k.unit === "percent"
              ? `${k.value}%`
              : `${k.value} days`,
        target: [
          k.target.min !== undefined ? `min ${k.target.min}` : null,
          k.target.max !== undefined ? `max ${k.target.max}` : null,
        ]
          .filter(Boolean)
          .join(", "),
        basis:
          k.unit === "days"
            ? `${k.denominator} reports`
            : `${k.numerator} of ${k.denominator}`,
      })),
      KPI_COLUMNS,
      addHeaders(kpiSheet, KPI_COLUMNS, 1),
    );

    const buffer = await toBuffer(workbook);
    return new NextResponse(Buffer.from(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="qa-pack-fy${cycle.fiscalYear}-${cycle.kind.toLowerCase()}.xlsx"`,
      },
    });
  } catch (error) {
    console.error("QA pack export error:", error);
    return NextResponse.json(
      { error: "Failed to generate the QA pack" },
      { status: 500 },
    );
  }
}
