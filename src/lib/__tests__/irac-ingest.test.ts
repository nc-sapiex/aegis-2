import { describe, it, expect } from "vitest";
import {
  ingestIracCsv,
  mapIracHeaders,
  parseCsvDate,
  iracTemplateHeader,
} from "../irac-ingest";

const AS_ON = "2026-03-31";
const HEADER =
  "Branch Code,Account No,Borrower Name,Product,Facility Type,Sector,Sanction Limit,Outstanding,Overdue Since,Security Value,Asset Classification,Provision Held";

describe("parseCsvDate", () => {
  it("accepts ISO and Indian day-first dates", () => {
    expect(parseCsvDate("2026-01-05")).toBe("2026-01-05");
    expect(parseCsvDate("05-01-2026")).toBe("2026-01-05");
    expect(parseCsvDate("5/1/2026")).toBe("2026-01-05");
  });
  it("rejects impossible dates", () => {
    expect(parseCsvDate("31-02-2026")).toBeNull();
    expect(parseCsvDate("2026/01/05")).toBeNull();
    expect(parseCsvDate("")).toBeNull();
  });
});

describe("mapIracHeaders", () => {
  it("matches common CBS spellings case- and separator-insensitively", () => {
    const { mapping, missing } = mapIracHeaders([
      "SOL_ID",
      "LOAN-ACCOUNT-NO",
      "Scheme Code",
      "Sanctioned Limit",
      "OS Amount",
      "DPD",
      "Realisable Security",
      "IRAC Status",
      "Provision",
    ]);
    expect(missing).toEqual([]);
    expect(mapping.branchCode).toBe("SOL_ID");
    expect(mapping.accountNo).toBe("LOAN-ACCOUNT-NO");
    expect(mapping.dpd).toBe("DPD");
  });

  it("names every missing required column, and needs overdue-since or DPD", () => {
    const { missing } = mapIracHeaders(["Account No", "Outstanding"]);
    expect(missing).toEqual([
      "Branch code",
      "Product",
      "Sanction limit",
      "Security value",
      "Bank classification",
      "Provision held",
      "Overdue since or DPD",
    ]);
  });

  it("the template header maps fully", () => {
    expect(mapIracHeaders(iracTemplateHeader().split(",")).missing).toEqual([]);
  });
});

describe("ingestIracCsv", () => {
  it("parses a valid row, deriving DPD from overdue-since", () => {
    const csv = `${HEADER}\nB01,A001,"Patil, R.",HL,Term Loan,Housing,"5,00,000",4.5e3,01-01-2026,0,Standard,₹ 18.00`;
    const r = ingestIracCsv(csv, AS_ON);
    // 4.5e3 is not an accepted amount format
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([
      {
        rowNumber: 2,
        field: "Outstanding",
        message: '"4.5e3" is not a non-negative amount.',
      },
    ]);

    const ok = ingestIracCsv(
      `${HEADER}\nB01,A001,"Patil, R.",HL,Term Loan,Housing,"5,00,000",450000.50,01-01-2026,600000,Standard,₹ 1800.00`,
      AS_ON,
    );
    expect(ok.errors).toEqual([]);
    expect(ok.rows).toEqual([
      {
        rowNumber: 2,
        branchCode: "B01",
        accountNo: "A001",
        borrowerName: "Patil, R.",
        product: "HL",
        facilityType: "TERM_LOAN",
        sector: "HOUSING",
        sanctionLimit: 500000,
        outstanding: 450000.5,
        overdueSince: "2026-01-01",
        dpd: 89,
        securityValue: 600000,
        bankClassification: "STANDARD",
        bankProvision: 1800,
      },
    ]);
  });

  it("uses the DPD column when overdue-since is blank, and defaults facility and sector", () => {
    const csv =
      "Branch,Account Number,Product,Limit,Outstanding,DPD,Security,Classification,Provision\n" +
      "B02,X9,CC,100000,95000,120,50000,SS,9500";
    const r = ingestIracCsv(csv, AS_ON);
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({
      facilityType: "TERM_LOAN",
      sector: "OTHER",
      dpd: 120,
      overdueSince: null,
      bankClassification: "SUB_STANDARD",
      borrowerName: null,
    });
  });

  it("accepts bank class spellings: D1, Doubtful-2, SMA-2, LOSS", () => {
    const csv =
      "Branch,Account Number,Product,Limit,Outstanding,DPD,Security,Classification,Provision\n" +
      "B,1,P,1,1,0,0,D1,0\nB,2,P,1,1,0,0,Doubtful-2,0\nB,3,P,1,1,0,0,SMA-2,0\nB,4,P,1,1,0,0,LOSS,0";
    const r = ingestIracCsv(csv, AS_ON);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.bankClassification)).toEqual([
      "DOUBTFUL_1",
      "DOUBTFUL_2",
      "STANDARD",
      "LOSS",
    ]);
  });

  it("rejects bad rows with row numbers and keeps the good ones", () => {
    const csv = [
      HEADER,
      "B01,A001,,HL,,,100,100,,0,Standard,0",
      ",A002,,HL,,,100,-5,,0,Standard,0",
      "B01,A003,,HL,Lease,Mining,100,100,2026-04-01,0,Great,0",
      "B01,A001,,HL,,,100,100,,0,Standard,0",
    ].join("\n");
    const r = ingestIracCsv(csv, AS_ON);
    expect(r.totalRows).toBe(4);
    expect(r.rows.map((x) => x.accountNo)).toEqual(["A001"]);
    expect(r.rejectedRows).toBe(3);
    expect(r.errors).toEqual([
      { rowNumber: 3, field: "Branch code", message: "Required." },
      {
        rowNumber: 3,
        field: "Outstanding",
        message: '"-5" is not a non-negative amount.',
      },
      {
        rowNumber: 4,
        field: "Bank classification",
        message: '"Great" is not an IRAC class.',
      },
      {
        rowNumber: 4,
        field: "Facility type",
        message: '"Lease" is not a facility type.',
      },
      { rowNumber: 4, field: "Sector", message: '"Mining" is not a sector.' },
      {
        rowNumber: 4,
        field: "Overdue since",
        message: "Is after the as-on date.",
      },
      {
        rowNumber: 5,
        field: "Account number",
        message: "Appears twice in the file.",
      },
    ]);
  });

  it("rejects the whole file when a required column is missing", () => {
    const r = ingestIracCsv("Account No,Outstanding\nA1,100", AS_ON);
    expect(r.rows).toEqual([]);
    expect(r.missingColumns.length).toBeGreaterThan(0);
    expect(r.rejectedRows).toBe(1);
  });

  it("throws on a malformed as-on date (caller bug, not user data)", () => {
    expect(() => ingestIracCsv(HEADER, "31/03/2026")).toThrow();
  });
});
