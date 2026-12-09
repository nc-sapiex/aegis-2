import { describe, it, expect } from "vitest";
import {
  MAX_IMPORT_ROWS,
  parseAmount,
  parseDate,
  parseDealCsv,
  parseInvestmentCsv,
  parseStatementCsv,
} from "@/lib/treasury-import";

describe("parseAmount / parseDate", () => {
  it("reads Indian-grouped amounts", () => {
    expect(parseAmount("12,34,567.50")).toBe(1234567.5);
    expect(parseAmount("₹ 1,000")).toBe(1000);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("ten")).toBeNaN();
  });

  it("reads ISO and Indian-order dates and rejects impossible ones", () => {
    expect(parseDate("2031-03-31")?.toISOString()).toBe(
      "2031-03-31T00:00:00.000Z",
    );
    expect(parseDate("31/03/2031")?.toISOString()).toBe(
      "2031-03-31T00:00:00.000Z",
    );
    expect(parseDate("31-02-2031")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });
});

describe("parseInvestmentCsv", () => {
  const header =
    "Security Name,ISIN,SLR Category,Category,Face Value (₹),Book Value,Market Value,Holding Form,Rating,Maturity Date";

  it("parses a valid register", () => {
    const csv = [
      header,
      '7.26% GS 2033,IN0020220151,SLR,HTM,"1,00,00,000","99,50,000.00",,SGL,,2033-02-06',
      "XYZ Bank Bond,INE000A08011,Non-SLR,AFS,500000,500000,498000,DEMAT,CRISIL AA,",
    ].join("\n");
    const { rows, errors } = parseInvestmentCsv(csv);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      securityName: "7.26% GS 2033",
      isin: "IN0020220151",
      securityType: "SLR",
      classification: "HTM",
      faceValue: 10000000,
      bookValue: 9950000,
      marketValue: null,
      holdingForm: "SGL",
    });
    expect(rows[1]).toMatchObject({
      securityType: "NON_SLR",
      rating: "CRISIL AA",
      maturityDate: null,
    });
  });

  it("reports every bad row and returns no rows", () => {
    const csv = [
      header,
      "Good,IN0020220151,SLR,HTM,100,100,,SGL,,",
      ",BADISIN,maybe,XYZ,-1,abc,,SAFE,,31-13-2030",
      "No ISIN,,SLR,AFS,100,100,,CSGL,,",
    ].join("\n");
    const { rows, errors } = parseInvestmentCsv(csv);
    expect(rows).toEqual([]);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/^Line 3: security name is missing/);
    expect(errors[0]).toMatch(/ISIN "BADISIN"/);
    expect(errors[0]).toMatch(/holding form/);
    expect(errors[1]).toMatch(/^Line 4: an SGL or CSGL holding needs an ISIN/);
  });

  it("refuses an empty or oversized file", () => {
    expect(parseInvestmentCsv(header).errors).toEqual([
      "The file has no data rows.",
    ]);
    const big = [header]
      .concat(
        Array.from(
          { length: MAX_IMPORT_ROWS + 1 },
          () => "S,IN0020220151,SLR,HTM,1,1,,SGL,,",
        ),
      )
      .join("\n");
    expect(parseInvestmentCsv(big).errors[0]).toMatch(/limit is/);
  });
});

describe("parseStatementCsv", () => {
  it("parses ISIN and face value", () => {
    const { rows, errors } = parseStatementCsv(
      'ISIN,Face Value\nIN0020220151,"1,00,00,000"\nin0020220169,500',
    );
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { isin: "IN0020220151", faceValue: 10000000 },
      { isin: "IN0020220169", faceValue: 500 },
    ]);
  });

  it("rejects bad ISINs", () => {
    expect(parseStatementCsv("ISIN,Face Value\nX,1").errors[0]).toMatch(
      /Line 2/,
    );
  });
});

describe("parseDealCsv", () => {
  it("parses deals, treating a blank broker as direct", () => {
    const { rows, errors } = parseDealCsv(
      [
        "Deal Date,Deal Ref,ISIN,Side,Amount,Broker,Counterparty Type",
        "01/06/2026,D1,IN0020220151,Purchase,1000000,Alpha Securities,OTHER",
        "2026-06-02,D2,,SELL,500000,,BANK",
      ].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({
      side: "BUY",
      brokerName: "Alpha Securities",
      counterpartyType: "OTHER",
    });
    expect(rows[1]).toMatchObject({
      side: "SELL",
      brokerName: null,
      counterpartyType: "BANK",
    });
  });

  it("rejects a zero amount and an unknown side", () => {
    const { errors } = parseDealCsv("Deal Date,Side,Amount\n2026-06-01,HOLD,0");
    expect(errors[0]).toMatch(/side must be BUY or SELL; amount must be/);
  });
});
