import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { agendaPackWorkbook, sheetName } from "../governance-agenda-xlsx";
import {
  assembleAgendaPack,
  notConnectedSection,
  section,
} from "../governance-agenda";

describe("sheetName", () => {
  it("strips characters Excel forbids and fits 31 characters", () => {
    const name = sheetName(
      12,
      "Compliance on RBI inspection / statutory [audit] observations",
    );
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[[\]:*?/\\]/);
    expect(name.startsWith("12. ")).toBe(true);
  });
});

describe("agendaPackWorkbook", () => {
  it("writes a contents sheet and one sheet per section", async () => {
    const pack = assembleAgendaPack({
      title: "ACB meeting pack",
      committeeName: "ACB",
      periodLabel: "Q3 FY 2026-27",
      meetingDate: null,
      generatedAt: "2026-12-09T00:00:00.000Z",
      generatedBy: "HIA",
      sections: [
        section({
          key: "serious_irregularities",
          title: "Serious irregularities",
          source: "Observations",
          figures: [{ label: "Open", value: 1 }],
          columns: ["Branch", "Observation"],
          rows: [["Main", "Cash shortage"]],
        }),
        notConnectedSection("irac_deviations", "IRAC deviation summary"),
      ],
    });
    const buffer = await agendaPackWorkbook(pack, "Test Co-op Bank");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Contents",
      "1. Serious irregularities",
      "2. IRAC deviation summary",
    ]);
    const contents = wb.getWorksheet("Contents")!;
    expect(contents.getRow(1).getCell(1).value).toBe("Test Co-op Bank");
    expect(contents.getRow(7).getCell(4).value).toBe("Not connected");
    const first = wb.getWorksheet("1. Serious irregularities")!;
    const values = first
      .getSheetValues()
      .flat()
      .filter((v) => typeof v === "string");
    expect(values).toContain("Cash shortage");
  });
});
