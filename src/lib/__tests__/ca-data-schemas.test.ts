import { describe, it, expect } from "vitest";
import {
  CA_DOMAIN_SCHEMAS,
  CA_DOMAINS,
  parseCaNumber,
  parseCaDate,
  parseCaTime,
  parseCaBoolean,
  mapHeaders,
  validateDataset,
  templateHeader,
  SAMPLE_ISSUE_LIMIT,
} from "@/lib/ca-data-schemas";
import { csvUploadBatch } from "@/lib/ca-data-source";

describe("value parsers", () => {
  it("parses Indian-grouped and decorated amounts", () => {
    expect(parseCaNumber("12,34,567.50")).toBe(1234567.5);
    expect(parseCaNumber("₹ 5,000")).toBe(5000);
    expect(parseCaNumber("Rs. 700")).toBe(700);
    expect(parseCaNumber("(1,200)")).toBe(-1200);
    expect(parseCaNumber("-15")).toBe(-15);
    expect(parseCaNumber("12a")).toBeNull();
    expect(parseCaNumber("")).toBeNull();
  });

  it("parses the date formats bank exports use", () => {
    expect(parseCaDate("2026-03-05")).toBe("2026-03-05");
    expect(parseCaDate("2026-03-05T10:00:00Z")).toBe("2026-03-05");
    expect(parseCaDate("05/03/2026")).toBe("2026-03-05");
    expect(parseCaDate("5-3-2026")).toBe("2026-03-05");
    expect(parseCaDate("05.03.2026")).toBe("2026-03-05");
    expect(parseCaDate("05-Mar-2026")).toBe("2026-03-05");
    expect(parseCaDate("5 March 2026")).toBe("2026-03-05");
  });

  it("rejects impossible dates", () => {
    expect(parseCaDate("31/02/2026")).toBeNull();
    expect(parseCaDate("2026-13-01")).toBeNull();
    expect(parseCaDate("yesterday")).toBeNull();
  });

  it("parses 24-hour and 12-hour times", () => {
    expect(parseCaTime("14:05")).toBe("14:05");
    expect(parseCaTime("9:05:33")).toBe("09:05");
    expect(parseCaTime("2:05 PM")).toBe("14:05");
    expect(parseCaTime("12:10 am")).toBe("00:10");
    expect(parseCaTime("12:10 PM")).toBe("12:10");
    expect(parseCaTime("25:00")).toBeNull();
    expect(parseCaTime("13:00 PM")).toBeNull();
  });

  it("parses yes/no flags", () => {
    expect(parseCaBoolean("Y")).toBe(true);
    expect(parseCaBoolean("no")).toBe(false);
    expect(parseCaBoolean("maybe")).toBeNull();
  });
});

describe("domain schemas", () => {
  it("declares all six SDD domains with a row key and branch column that exist", () => {
    expect(CA_DOMAINS).toHaveLength(6);
    for (const d of CA_DOMAINS) {
      const s = CA_DOMAIN_SCHEMAS[d];
      const keys = s.columns.map((c) => c.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const k of s.rowKey) expect(keys).toContain(k);
      if (s.branchColumn) expect(keys).toContain(s.branchColumn);
      for (const k of s.rowKey) {
        expect(s.columns.find((c) => c.key === k)?.required).toBe(true);
      }
    }
  });

  it("builds a template header from column labels", () => {
    expect(templateHeader(CA_DOMAIN_SCHEMAS.STAFF)).toBe(
      "Employee ID,Name,Branch Code,Designation,CBS User ID,Staff Account No,Posted Since,Last Leave Date",
    );
  });
});

describe("mapHeaders", () => {
  it("matches keys, labels and aliases regardless of case and punctuation", () => {
    const { mapping, unmapped } = mapHeaders(CA_DOMAIN_SCHEMAS.TRANSACTIONS, [
      "TXN ID",
      "account_number",
      "Branch",
      "Date",
      "AMOUNT",
      "Type",
      "Remarks",
    ]);
    expect(mapping).toMatchObject({
      txnId: "TXN ID",
      accountNo: "account_number",
      branchCode: "Branch",
      txnDate: "Date",
      amount: "AMOUNT",
      txnType: "Type",
    });
    expect(unmapped).toEqual(["Remarks"]);
  });
});

describe("validateDataset", () => {
  const schema = CA_DOMAIN_SCHEMAS.TRANSACTIONS;
  const csv = [
    "Transaction ID,Account No,Branch Code,Date,Time,Amount,Type,Channel",
    'T1,A1,B01,01/12/2026,10:15,"1,00,000",credit,cash',
    "T2,A1,B01,2026-12-01,,5000,DEBIT,TRANSFER",
    "T2,A9,B01,2026-12-01,,5000,DEBIT,TRANSFER", // duplicate key
    "T3,,B02,2026-12-01,,5000,DEBIT,", // missing account
    "T4,A4,B02,2026-12-40,,abc,DEBIT,", // invalid date + amount
    "T5,A5,B02,2026-12-01,,10,GIFT,", // invalid enum
  ].join("\n");

  it("counts missing, invalid and duplicate values and keeps only clean rows", () => {
    const batch = csvUploadBatch({
      domain: "TRANSACTIONS",
      fileName: "t.csv",
      asOfDate: "2026-12-01",
      text: csv,
    });
    const { report, rows } = validateDataset(schema, batch.headers, batch.rows);
    expect(report.totalRows).toBe(6);
    expect(report.validRows).toBe(2);
    expect(report.rejectedRows).toBe(4);
    expect(report.missingCount).toBe(1);
    expect(report.invalidCount).toBe(3);
    expect(report.duplicateCount).toBe(1);
    expect(report.columnIssues.txnDate).toEqual({ missing: 0, invalid: 1 });
    expect(report.columnIssues.accountNo).toEqual({ missing: 1, invalid: 0 });
    expect(report.sampleIssues).toContainEqual({
      row: 3,
      column: "txnId",
      kind: "duplicate",
      value: "T2",
    });
    expect(rows.map((r) => r.rowKey)).toEqual(["T1", "T2"]);
  });

  it("normalises values for the rule engine", () => {
    const batch = csvUploadBatch({
      domain: "TRANSACTIONS",
      fileName: "t.csv",
      asOfDate: "2026-12-01",
      text: csv,
    });
    const { rows } = validateDataset(schema, batch.headers, batch.rows);
    expect(rows[0]).toEqual({
      rowNumber: 1,
      rowKey: "T1",
      branchCode: "B01",
      data: expect.objectContaining({
        txnDate: "2026-12-01",
        txnTime: "10:15",
        amount: 100000,
        txnType: "CREDIT",
        channel: "CASH",
        makerId: null,
      }),
    });
  });

  it("rejects every row when a required column is absent", () => {
    const { report, rows } = validateDataset(
      schema,
      ["Transaction ID", "Amount"],
      [{ "Transaction ID": "T1", Amount: "5" }],
    );
    expect(report.missingColumns).toEqual([
      "accountNo",
      "branchCode",
      "txnDate",
      "txnType",
    ]);
    expect(report.validRows).toBe(0);
    expect(rows).toEqual([]);
  });

  it("caps the sample of issues", () => {
    const raw = Array.from({ length: SAMPLE_ISSUE_LIMIT + 20 }, (_, i) => ({
      "Employee ID": `E${i}`,
      Name: "",
      "Branch Code": "B",
    }));
    const { report } = validateDataset(
      CA_DOMAIN_SCHEMAS.STAFF,
      ["Employee ID", "Name", "Branch Code"],
      raw,
    );
    expect(report.missingCount).toBe(SAMPLE_ISSUE_LIMIT + 20);
    expect(report.sampleIssues).toHaveLength(SAMPLE_ISSUE_LIMIT);
  });

  it("strips a UTF-8 byte-order mark from an uploaded file", () => {
    const batch = csvUploadBatch({
      domain: "STAFF",
      fileName: "s.csv",
      asOfDate: "2026-12-01",
      text: "﻿Employee ID,Name,Branch Code\nE1,Asha,B01",
    });
    expect(batch.headers[0]).toBe("Employee ID");
    expect(
      validateDataset(CA_DOMAIN_SCHEMAS.STAFF, batch.headers, batch.rows).report
        .validRows,
    ).toBe(1);
  });
});
