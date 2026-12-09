import React from "react";
import ExcelJS from "exceljs";
import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { InspectionPackDocument } from "@/components/pdf-report/inspection-pack-document";
import { inspectionPackToXlsx } from "@/lib/excel-export/inspection-pack-xlsx";
import {
  INSPECTION_COMPONENTS,
  notEnabledComponent,
  type InspectionPack,
} from "../inspection-pack";
import { createZip } from "../zip-store";

const pack: InspectionPack = {
  bankName: "Test Co-op Bank",
  fiscalYearLabel: "2026-27",
  asOfLabel: "09 Dec 2026",
  generatedAtLabel: "09 Dec 2026, 10:00",
  components: INSPECTION_COMPONENTS.map((def) =>
    def.id === "HOUSEKEEPING"
      ? {
          def,
          status: "READY" as const,
          sections: [
            {
              kind: "facts" as const,
              title: "Position for Nov 2026",
              facts: [{ label: "Red", value: "2" }],
            },
            {
              kind: "table" as const,
              title: "Branch-wise",
              columns: [
                { key: "branch", header: "Branch" },
                { key: "amount", header: "Suspense", align: "right" as const },
              ],
              rows: Array.from({ length: 80 }, (_, i) => ({
                branch: `B${i}`,
                amount: "₹12,34,567.00",
              })),
              emptyText: "None",
            },
          ],
        }
      : notEnabledComponent(def, "Data source not enabled. Test."),
  ),
};

describe("inspection pack writers", () => {
  it("renders a multi-page PDF", async () => {
    const pdf = await renderToBuffer(
      React.createElement(InspectionPackDocument, {
        pack,
      }) as unknown as Parameters<typeof renderToBuffer>[0],
    );
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
  }, 30_000);

  it("writes a workbook with a contents sheet and nine component sheets", async () => {
    const bytes = await inspectionPackToXlsx(pack);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((s) => s.name)).toHaveLength(10);
    expect(wb.worksheets[0].name).toBe("Contents");
    expect(wb.getWorksheet("7. Housekeeping Health Summary")).toBeDefined();
  });

  it("bundles both into one zip", async () => {
    const xlsx = await inspectionPackToXlsx(pack);
    const zip = createZip(
      [
        { name: "pack.pdf", data: new Uint8Array([37, 80, 68, 70]) },
        { name: "pack.xlsx", data: xlsx },
      ],
      new Date(2026, 11, 9),
    );
    expect(zip.length).toBeGreaterThan(xlsx.length);
  });
});
