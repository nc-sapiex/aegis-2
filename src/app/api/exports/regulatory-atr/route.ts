import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import React from "react";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { prismaForTenant } from "@/data-access/prisma";
import { getAtrExportRows } from "@/data-access/regulatory";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { isRegulatorySource, sourceLabel } from "@/lib/regulatory-hub";
import {
  ATR_EXPORT_COLUMNS,
  buildAtrExportRecords,
  formatCalendarDate,
} from "@/lib/atr-export";
import {
  addDataRows,
  addHeaders,
  autoFitColumns,
  createWorkbook,
  mergeHeaderRows,
  toBuffer,
} from "@/lib/excel-export";
import { AtrReportDocument } from "@/components/pdf-report/atr-report-document";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * GET /api/exports/regulatory-atr?format=xlsx|pdf&source=…&reference=…
 *
 * Action Taken Report export for the Regulatory Hub (SDD M19). Tenant from
 * the session; requires regulatory:read and the regulatory_hub flag.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await getRequiredSession();
    const { tenantId } = session.user;

    if (!hasPermission(session.user.roles, "regulatory:read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.regulatoryHub))) {
      return NextResponse.json(
        { error: "Regulatory Hub is not enabled" },
        { status: 404 },
      );
    }

    const params = request.nextUrl.searchParams;
    const format = params.get("format") === "pdf" ? "pdf" : "xlsx";
    const sourceParam = params.get("source") ?? "";
    const source = isRegulatorySource(sourceParam) ? sourceParam : undefined;
    const referenceNo = params.get("reference")?.slice(0, 50) || undefined;

    const tenant = await prismaForTenant(tenantId).tenant.findFirst({
      where: { id: tenantId },
      select: { name: true },
    });
    const bankName = tenant?.name ?? "AEGIS Audit Platform";

    const now = new Date();
    const rows = await getAtrExportRows(tenantId, { source, referenceNo });
    const records = buildAtrExportRecords(rows, now);
    const scope = referenceNo
      ? `Reference ${referenceNo}`
      : source
        ? sourceLabel(source)
        : "All sources";
    const dateStr = now.toISOString().slice(0, 10);

    if (format === "pdf") {
      const pdf = await renderToBuffer(
        React.createElement(AtrReportDocument, {
          bankName,
          generatedAt: formatCalendarDate(now),
          scope,
          records,
        }) as Parameters<typeof renderToBuffer>[0],
      );
      return new NextResponse(new Uint8Array(pdf) as unknown as BodyInit, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="atr-${dateStr}.pdf"`,
        },
      });
    }

    const { workbook, sheet, dataStartRow } = createWorkbook({
      bankName,
      exportType: `Action Taken Report — ${scope}`,
      sheetName: "ATR",
    });
    const nextRow = addHeaders(sheet, ATR_EXPORT_COLUMNS, dataStartRow);
    addDataRows(
      sheet,
      records as unknown as Record<string, unknown>[],
      ATR_EXPORT_COLUMNS,
      nextRow,
    );
    mergeHeaderRows(sheet, ATR_EXPORT_COLUMNS.length);
    autoFitColumns(sheet, ATR_EXPORT_COLUMNS);
    const buffer = await toBuffer(workbook);

    return new NextResponse(Buffer.from(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="atr-${dateStr}.xlsx"`,
      },
    });
  } catch (error) {
    logger.error({ error }, "ATR export failed");
    return NextResponse.json(
      { error: "Failed to generate the ATR export" },
      { status: 500 },
    );
  }
}
