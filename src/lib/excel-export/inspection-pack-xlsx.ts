import "server-only";
import ExcelJS from "exceljs";
import { toBuffer } from "@/lib/excel-export";
import { packToSheets, type InspectionPack } from "@/lib/inspection-pack";

/**
 * RBI Inspection Support Pack as a workbook: a Contents sheet, then one
 * sheet per component in SDD order (layout from packToSheets).
 */
export async function inspectionPackToXlsx(
  pack: InspectionPack,
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "AEGIS Audit Platform";
  workbook.title = `RBI Inspection Support Pack FY ${pack.fiscalYearLabel}`;

  for (const sheetData of packToSheets(pack)) {
    const sheet = workbook.addWorksheet(sheetData.name);
    const widths: number[] = [];
    sheetData.rows.forEach((row, i) => {
      const added = sheet.addRow(row);
      if (i === 0) added.font = { bold: true, size: 13 };
      row.forEach((cell, c) => {
        const len = cell == null ? 0 : String(cell).length;
        widths[c] = Math.max(widths[c] ?? 10, Math.min(len + 2, 60));
      });
    });
    widths.forEach((w, c) => {
      sheet.getColumn(c + 1).width = w;
    });
  }

  return new Uint8Array(await toBuffer(workbook));
}
