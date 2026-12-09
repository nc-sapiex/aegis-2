import { describe, it, expect } from "vitest";
import { MAX_BULK_PARAS, parseBulkParas } from "../regulatory-bulk-paras";

describe("parseBulkParas", () => {
  it("parses tab-separated rows pasted from a spreadsheet, skipping the header", () => {
    const text = [
      "Para No\tRisk category\tSeverity\tObservation",
      "2.1\tCredit\tMajor\tSanction without valuation report in 14 housing loans.",
      "2.2\tKYC/AML\tprocedural\tPeriodic KYC update pending for 312 accounts.",
    ].join("\n");
    const { rows, errors } = parseBulkParas(text);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      {
        line: 2,
        paraNo: "2.1",
        riskCategory: "CREDIT",
        severity: "HIGH",
        description: "Sanction without valuation report in 14 housing loans.",
      },
      {
        line: 3,
        paraNo: "2.2",
        riskCategory: "KYC_AML",
        severity: "LOW",
        description: "Periodic KYC update pending for 312 accounts.",
      },
    ]);
  });

  it("accepts pipes, CRLF, blank lines and an empty category", () => {
    const { rows, errors } = parseBulkParas(
      "3.4 | | critical | Board did not review large exposures.\r\n\r\n3.5|IT|minor|Password policy not enforced on CBS.",
    );
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.paraNo, r.riskCategory, r.severity])).toEqual([
      ["3.4", null, "CRITICAL"],
      ["3.5", "IT_CYBER", "MEDIUM"],
    ]);
  });

  it("keeps extra delimiters inside the observation text", () => {
    const { rows } = parseBulkParas(
      "1 | Credit | High | Limits breached | see annex 2",
    );
    expect(rows[0].description).toBe("Limits breached see annex 2");
  });

  it("reports line-numbered errors without dropping the good rows", () => {
    const { rows, errors } = parseBulkParas(
      [
        "4.1\tCredit\tHigh\tValid observation text here.",
        "4.2\tCredit\tSevere\tUnknown severity here.",
        "4.3\tWeather\tLow\tUnknown category here.",
        "4.4\tCredit\tLow\tshort",
        "4.1\tCredit\tLow\tDuplicate para number text.",
        "only two\tcells",
      ].join("\n"),
    );
    expect(rows.map((r) => r.paraNo)).toEqual(["4.1"]);
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 6]);
    expect(errors[3].message).toMatch(/line 1/);
  });

  it("rejects more than the maximum number of paras", () => {
    const text = Array.from(
      { length: MAX_BULK_PARAS + 1 },
      (_, i) => `${i + 1}\tCredit\tLow\tObservation number ${i + 1}.`,
    ).join("\n");
    const { errors } = parseBulkParas(text);
    expect(errors.at(-1)?.message).toMatch(/At most/);
  });
});
