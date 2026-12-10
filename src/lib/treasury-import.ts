/**
 * CSV parsing for the treasury module: investment register, custodian / RBI
 * holding statements, and deal lists. Pure; returns parsed rows plus per-row
 * errors so the action can refuse a file with any error and show them all.
 */

import { parseCsvText } from "./loan-portfolio/csv-parser";

export const MAX_IMPORT_ROWS = 5000;

export interface ParseResult<T> {
  rows: T[];
  errors: string[];
}

/** "Face Value (₹)" → "face_value". */
function normaliseHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function normaliseRows(text: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const parsed = parseCsvText(text.replace(/^﻿/, ""));
  return {
    headers: parsed.headers.map(normaliseHeader),
    rows: parsed.rows.map((row) => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) out[normaliseHeader(k)] = v;
      return out;
    }),
  };
}

function pick(row: Record<string, string>, names: string[]): string {
  for (const n of names) {
    const v = row[n];
    if (v !== undefined && v.trim() !== "") return v.trim();
  }
  return "";
}

/** "12,34,567.50" / "₹ 1,000" → number; "" → null; garbage → NaN. */
export function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (cleaned === "") return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return Number.NaN;
  return Number(cleaned);
}

/** ISO yyyy-mm-dd, or dd-mm-yyyy / dd/mm/yyyy (Indian order). UTC midnight. */
export function parseDate(raw: string): Date | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!match) return null;
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return date;
}

const ISIN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

export function isIsin(value: string): boolean {
  return ISIN.test(value);
}

function tooMany<T>(count: number): ParseResult<T> | null {
  if (count === 0) {
    return { rows: [], errors: ["The file has no data rows."] };
  }
  if (count > MAX_IMPORT_ROWS) {
    return {
      rows: [],
      errors: [`The file has ${count} rows; the limit is ${MAX_IMPORT_ROWS}.`],
    };
  }
  return null;
}

// ─── investment register ────────────────────────────────────────────────────

export interface InvestmentImportRow {
  securityName: string;
  isin: string | null;
  securityType: "SLR" | "NON_SLR";
  classification: "HTM" | "AFS" | "HFT";
  faceValue: number;
  bookValue: number;
  marketValue: number | null;
  holdingForm: "SGL" | "CSGL" | "PHYSICAL" | "DEMAT";
  rating: string | null;
  maturityDate: Date | null;
}

export const INVESTMENT_CSV_HEADERS = [
  "security_name",
  "isin",
  "slr_category",
  "category",
  "face_value",
  "book_value",
  "market_value",
  "holding_form",
  "rating",
  "maturity_date",
] as const;

function slrCategory(raw: string): "SLR" | "NON_SLR" | null {
  const v = raw.toUpperCase().replace(/[\s-]+/g, "_");
  if (v === "SLR") return "SLR";
  if (v === "NON_SLR" || v === "NONSLR") return "NON_SLR";
  return null;
}

function holdingForm(raw: string): InvestmentImportRow["holdingForm"] | null {
  const v = raw.toUpperCase().trim();
  return v === "SGL" || v === "CSGL" || v === "PHYSICAL" || v === "DEMAT"
    ? v
    : null;
}

export function parseInvestmentCsv(
  text: string,
): ParseResult<InvestmentImportRow> {
  const { rows } = normaliseRows(text);
  const limited = tooMany<InvestmentImportRow>(rows.length);
  if (limited) return limited;

  const out: InvestmentImportRow[] = [];
  const errors: string[] = [];

  rows.forEach((row, index) => {
    const line = index + 2; // header is line 1
    const rowErrors: string[] = [];

    const securityName = pick(row, ["security_name", "security", "name"]);
    if (!securityName) rowErrors.push("security name is missing");

    const isinRaw = pick(row, ["isin"]).toUpperCase();
    if (isinRaw && !isIsin(isinRaw))
      rowErrors.push(`ISIN "${isinRaw}" is not valid`);

    const slr = slrCategory(pick(row, ["slr_category", "slr_non_slr", "slr"]));
    if (!slr) rowErrors.push("SLR category must be SLR or NON_SLR");

    const categoryRaw = pick(row, ["category", "classification"]).toUpperCase();
    const classification =
      categoryRaw === "HTM" || categoryRaw === "AFS" || categoryRaw === "HFT"
        ? categoryRaw
        : null;
    if (!classification) rowErrors.push("category must be HTM, AFS or HFT");

    const faceValue = parseAmount(pick(row, ["face_value", "face"]));
    if (faceValue === null || Number.isNaN(faceValue) || faceValue < 0) {
      rowErrors.push("face value must be a non-negative amount");
    }
    const bookValue = parseAmount(pick(row, ["book_value", "book"]));
    if (bookValue === null || Number.isNaN(bookValue) || bookValue < 0) {
      rowErrors.push("book value must be a non-negative amount");
    }
    const marketValue = parseAmount(pick(row, ["market_value", "market"]));
    if (
      marketValue !== null &&
      (Number.isNaN(marketValue) || marketValue < 0)
    ) {
      rowErrors.push("market value must be a non-negative amount");
    }

    const form = holdingForm(pick(row, ["holding_form", "form", "held_in"]));
    if (!form)
      rowErrors.push("holding form must be SGL, CSGL, PHYSICAL or DEMAT");
    if ((form === "SGL" || form === "CSGL") && !isinRaw) {
      rowErrors.push("an SGL or CSGL holding needs an ISIN");
    }

    const maturityRaw = pick(row, ["maturity_date", "maturity"]);
    const maturityDate = maturityRaw ? parseDate(maturityRaw) : null;
    if (maturityRaw && !maturityDate) {
      rowErrors.push(`maturity date "${maturityRaw}" is not a date`);
    }

    if (rowErrors.length > 0) {
      errors.push(`Line ${line}: ${rowErrors.join("; ")}.`);
      return;
    }
    out.push({
      securityName,
      isin: isinRaw || null,
      securityType: slr!,
      classification: classification!,
      faceValue: faceValue!,
      bookValue: bookValue!,
      marketValue,
      holdingForm: form!,
      rating: pick(row, ["rating"]) || null,
      maturityDate,
    });
  });

  return { rows: errors.length > 0 ? [] : out, errors };
}

// ─── custodian / RBI statement ──────────────────────────────────────────────

export interface StatementImportRow {
  isin: string;
  faceValue: number;
}

export function parseStatementCsv(
  text: string,
): ParseResult<StatementImportRow> {
  const { rows } = normaliseRows(text);
  const limited = tooMany<StatementImportRow>(rows.length);
  if (limited) return limited;

  const out: StatementImportRow[] = [];
  const errors: string[] = [];
  rows.forEach((row, index) => {
    const line = index + 2;
    const isin = pick(row, ["isin", "security_code"]).toUpperCase();
    const face = parseAmount(
      pick(row, ["face_value", "face", "balance", "holding"]),
    );
    const rowErrors: string[] = [];
    if (!isIsin(isin)) rowErrors.push(`ISIN "${isin}" is not valid`);
    if (face === null || Number.isNaN(face) || face < 0) {
      rowErrors.push("face value must be a non-negative amount");
    }
    if (rowErrors.length > 0) {
      errors.push(`Line ${line}: ${rowErrors.join("; ")}.`);
      return;
    }
    out.push({ isin, faceValue: face! });
  });
  return { rows: errors.length > 0 ? [] : out, errors };
}

// ─── deals ──────────────────────────────────────────────────────────────────

export interface DealImportRow {
  dealDate: Date;
  dealRef: string | null;
  isin: string | null;
  side: "BUY" | "SELL";
  amount: number;
  brokerName: string | null;
  counterpartyType: "BANK" | "OTHER";
}

export function parseDealCsv(text: string): ParseResult<DealImportRow> {
  const { rows } = normaliseRows(text);
  const limited = tooMany<DealImportRow>(rows.length);
  if (limited) return limited;

  const out: DealImportRow[] = [];
  const errors: string[] = [];
  rows.forEach((row, index) => {
    const line = index + 2;
    const rowErrors: string[] = [];

    const dateRaw = pick(row, ["deal_date", "date", "trade_date"]);
    const dealDate = parseDate(dateRaw);
    if (!dealDate) rowErrors.push(`deal date "${dateRaw}" is not a date`);

    const sideRaw = pick(row, ["side", "type", "buy_sell"]).toUpperCase();
    const side =
      sideRaw === "BUY" || sideRaw === "PURCHASE"
        ? "BUY"
        : sideRaw === "SELL" || sideRaw === "SALE"
          ? "SELL"
          : null;
    if (!side) rowErrors.push("side must be BUY or SELL");

    const amount = parseAmount(pick(row, ["amount", "deal_amount", "value"]));
    if (amount === null || Number.isNaN(amount) || amount <= 0) {
      rowErrors.push("amount must be a positive amount");
    }

    const isinRaw = pick(row, ["isin"]).toUpperCase();
    if (isinRaw && !isIsin(isinRaw))
      rowErrors.push(`ISIN "${isinRaw}" is not valid`);

    const cpRaw = pick(row, [
      "counterparty_type",
      "counterparty",
    ]).toUpperCase();
    const counterpartyType = cpRaw === "BANK" ? "BANK" : "OTHER";

    if (rowErrors.length > 0) {
      errors.push(`Line ${line}: ${rowErrors.join("; ")}.`);
      return;
    }
    out.push({
      dealDate: dealDate!,
      dealRef: pick(row, ["deal_ref", "reference", "deal_no"]) || null,
      isin: isinRaw || null,
      side: side!,
      amount: amount!,
      brokerName: pick(row, ["broker", "broker_name"]) || null,
      counterpartyType,
    });
  });
  return { rows: errors.length > 0 ? [] : out, errors };
}
