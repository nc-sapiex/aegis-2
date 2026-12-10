import "server-only";
import type ExcelJS from "exceljs";
import {
  addDataRows,
  addHeaders,
  createWorkbook,
  toBuffer,
} from "@/lib/excel-export";
import { formatDay, type AgendaPack } from "@/lib/governance-agenda";

/** Excel sheet names: at most 31 chars, no []:*?/\ and unique. */
export function sheetName(number: number, title: string): string {
  const clean = title.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ");
  return `${number}. ${clean}`.slice(0, 31).trim();
}

/**
 * ACB agenda pack workbook: a Contents sheet with every section's figures,
 * then one sheet per section with its rows.
 */
export async function agendaPackWorkbook(
  pack: AgendaPack,
  bankName: string,
): Promise<ArrayBuffer> {
  const { workbook, sheet, dataStartRow } = createWorkbook({
    bankName,
    exportType: `${pack.title} — ${pack.committeeName}, ${pack.periodLabel}`,
    sheetName: "Contents",
  });

  const contentsColumns = [
    { header: "No.", key: "number", width: 6 },
    { header: "Agenda item", key: "title", width: 60 },
    { header: "Source", key: "source", width: 50 },
    { header: "Status", key: "status", width: 18 },
    { header: "Key figures", key: "figures", width: 80 },
  ];
  let row = addHeaders(sheet, contentsColumns, dataStartRow);
  row = addDataRows(
    sheet,
    pack.sections.map((sec) => ({
      number: sec.number,
      title: sec.title,
      source: sec.source,
      status:
        sec.status === "ready"
          ? "Ready"
          : sec.status === "empty"
            ? "Nothing to report"
            : "Not connected",
      figures: sec.figures.map((f) => `${f.label}: ${f.value}`).join("; "),
    })),
    contentsColumns,
    row,
  );
  sheet.getRow(row + 1).getCell(1).value =
    `Assembled from live data on ${formatDay(pack.generatedAt)}${pack.generatedBy ? ` by ${pack.generatedBy}` : ""}.`;

  for (const sec of pack.sections) {
    const ws: ExcelJS.Worksheet = workbook.addWorksheet(
      sheetName(sec.number, sec.title),
    );
    ws.getRow(1).getCell(1).value = `${sec.number}. ${sec.title}`;
    ws.getRow(1).getCell(1).font = { bold: true, size: 12 };
    ws.getRow(2).getCell(1).value = sec.source;
    let r = 4;
    for (const f of sec.figures) {
      ws.getRow(r).getCell(1).value = f.label;
      ws.getRow(r).getCell(2).value = f.value;
      r++;
    }
    if (sec.note) {
      ws.getRow(r).getCell(1).value = sec.note;
      r++;
    }
    if (sec.rows.length === 0) continue;
    const columns = sec.columns.map((header, i) => ({
      header,
      key: `c${i}`,
      width: i === 1 ? 50 : 18,
    }));
    const start = addHeaders(ws, columns, r + 1);
    addDataRows(
      ws,
      sec.rows.map((values) =>
        Object.fromEntries(values.map((v, i) => [`c${i}`, v])),
      ),
      columns,
      start,
    );
  }

  return toBuffer(workbook);
}
