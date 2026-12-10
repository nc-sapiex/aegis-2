import React from "react";
import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { assembleInspectionPack } from "@/data-access/inspection-pack";
import { InspectionPackDocument } from "@/components/pdf-report/inspection-pack-document";
import { inspectionPackToXlsx } from "@/lib/excel-export/inspection-pack-xlsx";
import { packFileStem } from "@/lib/inspection-pack";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { quarterOfDate } from "@/lib/risk-mis-engine";
import { createZip } from "@/lib/zip-store";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const FORMATS = ["zip", "pdf", "xlsx"] as const;
type Format = (typeof FORMATS)[number];

/**
 * GET /api/risk-mis/inspection-pack?fy=2026&format=zip|pdf|xlsx
 *
 * One-click RBI Inspection Support Pack (SDD p69). "zip" (default) bundles
 * the PDF and the XLSX. Requires report:generate and the risk_mis module.
 * Read-only: assembles from data already in the app.
 */
export async function GET(request: NextRequest) {
  const session = await getRequiredSession();
  const { tenantId } = session.user;

  if (!hasPermission(session.user.roles, "report:generate")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.riskMis))) {
    return NextResponse.json(
      { error: "The Risk MIS module is not enabled for this bank." },
      { status: 404 },
    );
  }

  const now = new Date();
  const params = request.nextUrl.searchParams;
  const fyParam = params.get("fy");
  const fiscalYear = fyParam ? Number(fyParam) : quarterOfDate(now).fiscalYear;
  if (!Number.isInteger(fiscalYear) || fiscalYear < 2000 || fiscalYear > 2100) {
    return NextResponse.json({ error: "Invalid fiscal year" }, { status: 400 });
  }
  const formatParam = params.get("format") ?? "zip";
  if (!(FORMATS as readonly string[]).includes(formatParam)) {
    return NextResponse.json({ error: "Invalid format" }, { status: 400 });
  }
  const format = formatParam as Format;

  try {
    const pack = await assembleInspectionPack(tenantId, fiscalYear, now);
    const stem = packFileStem(fiscalYear, now.toISOString());

    const pdf = async () =>
      new Uint8Array(
        await renderToBuffer(
          React.createElement(InspectionPackDocument, {
            pack,
          }) as unknown as Parameters<typeof renderToBuffer>[0],
        ),
      );

    let body: Uint8Array;
    let contentType: string;
    let filename: string;
    if (format === "pdf") {
      body = await pdf();
      contentType = "application/pdf";
      filename = `${stem}.pdf`;
    } else if (format === "xlsx") {
      body = await inspectionPackToXlsx(pack);
      contentType =
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      filename = `${stem}.xlsx`;
    } else {
      const [pdfBytes, xlsxBytes] = await Promise.all([
        pdf(),
        inspectionPackToXlsx(pack),
      ]);
      body = createZip(
        [
          { name: `${stem}.pdf`, data: pdfBytes },
          { name: `${stem}.xlsx`, data: xlsxBytes },
        ],
        now,
      );
      contentType = "application/zip";
      filename = `${stem}.zip`;
    }

    logger.info(
      {
        tenantId,
        userId: session.user.id,
        fiscalYear,
        format,
        components: pack.components.map((c) => `${c.def.id}:${c.status}`),
      },
      "RBI inspection pack generated",
    );

    return new NextResponse(Buffer.from(body), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logger.error({ error, tenantId }, "RBI inspection pack failed");
    return NextResponse.json(
      { error: "Failed to generate the inspection pack" },
      { status: 500 },
    );
  }
}
