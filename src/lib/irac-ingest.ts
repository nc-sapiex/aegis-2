/**
 * CBS loan-data CSV → validated IRAC loan rows (SDD M16 step 1).
 *
 * Reuses the loan-portfolio CSV reader (quoted fields, CRLF) and adds the
 * IRAC schema: header aliases common in UCB CBS exports, per-row validation,
 * and DPD derived from "overdue since" against the as-on date. Pure.
 */
import { z } from "zod";
import { parseCsvText } from "./loan-portfolio/csv-parser";
import {
  IRAC_CLASSES,
  IRAC_FACILITY_TYPES,
  IRAC_SECTORS,
  daysBetween,
  isIsoDate,
  type IracAssetClass,
  type IracFacilityType,
  type IracSector,
} from "./irac-engine";

export const IRAC_MAX_ROWS = 20000;
export const IRAC_MAX_REPORTED_ERRORS = 200;

export interface IracCsvRow {
  rowNumber: number;
  branchCode: string;
  accountNo: string;
  borrowerName: string | null;
  product: string;
  facilityType: IracFacilityType;
  sector: IracSector;
  sanctionLimit: number;
  outstanding: number;
  overdueSince: string | null;
  dpd: number;
  securityValue: number;
  bankClassification: IracAssetClass;
  bankProvision: number;
}

export interface IracRowError {
  rowNumber: number;
  field: string;
  message: string;
}

export interface IracIngestResult {
  headers: string[];
  missingColumns: string[];
  rows: IracCsvRow[];
  errors: IracRowError[];
  totalRows: number;
  rejectedRows: number;
}

/** Canonical field → accepted header spellings (compared lowercased, separators collapsed). */
export const IRAC_COLUMNS: Record<
  keyof Omit<IracCsvRow, "rowNumber">,
  { label: string; required: boolean; aliases: string[] }
> = {
  branchCode: {
    label: "Branch code",
    required: true,
    aliases: ["branch code", "branch", "branch id", "sol id", "br code"],
  },
  accountNo: {
    label: "Account number",
    required: true,
    aliases: [
      "account number",
      "account no",
      "acct no",
      "loan account no",
      "loan account number",
      "acc no",
    ],
  },
  borrowerName: {
    label: "Borrower",
    required: false,
    aliases: ["borrower", "borrower name", "customer name", "name"],
  },
  product: {
    label: "Product",
    required: true,
    aliases: ["product", "product code", "scheme", "scheme code", "loan type"],
  },
  facilityType: {
    label: "Facility type",
    required: false,
    aliases: ["facility type", "facility", "account type"],
  },
  sector: {
    label: "Sector",
    required: false,
    aliases: ["sector", "sector code", "segment"],
  },
  sanctionLimit: {
    label: "Sanction limit",
    required: true,
    aliases: [
      "sanction limit",
      "sanctioned limit",
      "sanction amount",
      "limit",
      "drawing power",
    ],
  },
  outstanding: {
    label: "Outstanding",
    required: true,
    aliases: ["outstanding", "outstanding balance", "balance", "os amount"],
  },
  overdueSince: {
    label: "Overdue since",
    required: false,
    aliases: [
      "overdue since",
      "overdue date",
      "irregular since",
      "npa due date",
      "first overdue date",
    ],
  },
  dpd: {
    label: "DPD",
    required: false,
    aliases: ["dpd", "days past due", "overdue days"],
  },
  securityValue: {
    label: "Security value",
    required: true,
    aliases: [
      "security value",
      "realisable security",
      "realizable security",
      "security",
      "collateral value",
    ],
  },
  bankClassification: {
    label: "Bank classification",
    required: true,
    aliases: [
      "bank classification",
      "asset classification",
      "asset class",
      "classification",
      "irac status",
    ],
  },
  bankProvision: {
    label: "Provision held",
    required: true,
    aliases: [
      "provision held",
      "provision",
      "bank provision",
      "provision amount",
    ],
  },
};

function norm(header: string): string {
  return header
    .toLowerCase()
    .replace(/[_\-./()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CLASS_ALIASES: Record<string, IracAssetClass> = {
  standard: "STANDARD",
  std: "STANDARD",
  sma: "STANDARD",
  "sma 0": "STANDARD",
  "sma 1": "STANDARD",
  "sma 2": "STANDARD",
  "sub standard": "SUB_STANDARD",
  substandard: "SUB_STANDARD",
  ss: "SUB_STANDARD",
  sub: "SUB_STANDARD",
  "doubtful 1": "DOUBTFUL_1",
  d1: "DOUBTFUL_1",
  "doubtful 2": "DOUBTFUL_2",
  d2: "DOUBTFUL_2",
  "doubtful 3": "DOUBTFUL_3",
  d3: "DOUBTFUL_3",
  loss: "LOSS",
};

const FACILITY_ALIASES: Record<string, IracFacilityType> = {
  "term loan": "TERM_LOAN",
  tl: "TERM_LOAN",
  "cc od": "CC_OD",
  cc: "CC_OD",
  od: "CC_OD",
  "cash credit": "CC_OD",
  overdraft: "CC_OD",
  bills: "BILLS",
  "bills purchased": "BILLS",
  "agri short": "AGRI_SHORT",
  "agri long": "AGRI_LONG",
};

const SECTOR_ALIASES: Record<string, IracSector> = {
  agriculture: "AGRICULTURE",
  agri: "AGRICULTURE",
  sme: "SME",
  msme: "SME",
  cre: "CRE",
  "cre rh": "CRE_RH",
  housing: "HOUSING",
  other: "OTHER",
  others: "OTHER",
};

function enumValue<T extends string>(
  raw: string,
  all: readonly T[],
  aliases: Record<string, T>,
): T | null {
  const key = norm(raw);
  const upper = raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if ((all as readonly string[]).includes(upper)) return upper as T;
  return aliases[key] ?? null;
}

/** "1,23,456.78" / "₹ 1234" → 123456.78; null when not a number. */
function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "").replace(/^Rs\.?/i, "");
  if (cleaned === "") return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** Accepts YYYY-MM-DD, DD-MM-YYYY and DD/MM/YYYY (Indian order). */
export function parseCsvDate(raw: string): string | null {
  const s = raw.trim();
  if (isIsoDate(s)) return s;
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

const amountSchema = z.number().nonnegative().max(1e15);

/** Map file headers to canonical fields. */
export function mapIracHeaders(headers: string[]): {
  mapping: Partial<Record<keyof typeof IRAC_COLUMNS, string>>;
  missing: string[];
} {
  const mapping: Partial<Record<keyof typeof IRAC_COLUMNS, string>> = {};
  for (const [field, def] of Object.entries(IRAC_COLUMNS) as [
    keyof typeof IRAC_COLUMNS,
    (typeof IRAC_COLUMNS)[keyof typeof IRAC_COLUMNS],
  ][]) {
    const hit = headers.find((h) => def.aliases.includes(norm(h)));
    if (hit) mapping[field] = hit;
  }
  const missing = (
    Object.entries(IRAC_COLUMNS) as [
      keyof typeof IRAC_COLUMNS,
      (typeof IRAC_COLUMNS)[keyof typeof IRAC_COLUMNS],
    ][]
  )
    .filter(([f, d]) => d.required && !mapping[f])
    .map(([, d]) => d.label);
  if (!mapping.overdueSince && !mapping.dpd)
    missing.push("Overdue since or DPD");
  return { mapping, missing };
}

/**
 * Parse and validate a CBS loan export for an as-on date.
 *
 * A file missing a required column is rejected whole (no rows). Otherwise
 * each row is validated alone: bad rows are reported with their row number
 * (1-based, header = row 1) and good rows are returned. Account numbers must
 * be unique within the file.
 */
export function ingestIracCsv(text: string, asOn: string): IracIngestResult {
  if (!isIsoDate(asOn)) throw new Error(`Invalid as-on date: ${asOn}`);
  const { headers, rows: rawRows } = parseCsvText(text);
  const { mapping, missing } = mapIracHeaders(headers);

  if (missing.length > 0) {
    return {
      headers,
      missingColumns: missing,
      rows: [],
      errors: [],
      totalRows: rawRows.length,
      rejectedRows: rawRows.length,
    };
  }

  const rows: IracCsvRow[] = [];
  const errors: IracRowError[] = [];
  const seen = new Set<string>();
  let rejected = 0;

  rawRows.forEach((raw, i) => {
    const rowNumber = i + 2;
    const rowErrors: IracRowError[] = [];
    const get = (f: keyof typeof IRAC_COLUMNS) =>
      mapping[f] ? (raw[mapping[f]!] ?? "").trim() : "";
    const fail = (field: keyof typeof IRAC_COLUMNS, message: string) =>
      rowErrors.push({ rowNumber, field: IRAC_COLUMNS[field].label, message });

    const text = (f: keyof typeof IRAC_COLUMNS): string => {
      const v = get(f);
      if (!v && IRAC_COLUMNS[f].required) fail(f, "Required.");
      return v;
    };
    const amount = (f: keyof typeof IRAC_COLUMNS): number => {
      const v = get(f);
      const n = parseAmount(v);
      if (n === null || !amountSchema.safeParse(n).success) {
        fail(f, v ? `"${v}" is not a non-negative amount.` : "Required.");
        return 0;
      }
      return n;
    };

    const branchCode = text("branchCode");
    const accountNo = text("accountNo");
    const product = text("product");
    const borrowerName = get("borrowerName") || null;
    const sanctionLimit = amount("sanctionLimit");
    const outstanding = amount("outstanding");
    const securityValue = amount("securityValue");
    const bankProvision = amount("bankProvision");

    const classRaw = text("bankClassification");
    const bankClassification = classRaw
      ? enumValue(classRaw, IRAC_CLASSES, CLASS_ALIASES)
      : null;
    if (classRaw && !bankClassification)
      fail("bankClassification", `"${classRaw}" is not an IRAC class.`);

    const facilityRaw = get("facilityType");
    const facilityType = facilityRaw
      ? enumValue(facilityRaw, IRAC_FACILITY_TYPES, FACILITY_ALIASES)
      : "TERM_LOAN";
    if (!facilityType)
      fail("facilityType", `"${facilityRaw}" is not a facility type.`);

    const sectorRaw = get("sector");
    const sector = sectorRaw
      ? enumValue(sectorRaw, IRAC_SECTORS, SECTOR_ALIASES)
      : "OTHER";
    if (!sector) fail("sector", `"${sectorRaw}" is not a sector.`);

    let overdueSince: string | null = null;
    let dpd = 0;
    const overdueRaw = get("overdueSince");
    const dpdRaw = get("dpd");
    if (overdueRaw) {
      overdueSince = parseCsvDate(overdueRaw);
      if (!overdueSince) {
        fail("overdueSince", `"${overdueRaw}" is not a date (DD-MM-YYYY).`);
      } else if (overdueSince > asOn) {
        fail("overdueSince", "Is after the as-on date.");
      } else {
        dpd = daysBetween(overdueSince, asOn);
      }
    } else if (dpdRaw) {
      const n = Number(dpdRaw.replace(/,/g, ""));
      if (!Number.isInteger(n) || n < 0 || n > 36500) {
        fail("dpd", `"${dpdRaw}" is not a whole number of days.`);
      } else {
        dpd = n;
      }
    }

    if (accountNo) {
      if (seen.has(accountNo)) fail("accountNo", "Appears twice in the file.");
      seen.add(accountNo);
    }

    if (rowErrors.length > 0) {
      rejected++;
      errors.push(...rowErrors);
      return;
    }

    rows.push({
      rowNumber,
      branchCode,
      accountNo,
      borrowerName,
      product,
      facilityType: facilityType!,
      sector: sector!,
      sanctionLimit,
      outstanding,
      overdueSince,
      dpd,
      securityValue,
      bankClassification: bankClassification!,
      bankProvision,
    });
  });

  return {
    headers,
    missingColumns: [],
    rows,
    errors,
    totalRows: rawRows.length,
    rejectedRows: rejected,
  };
}

/** Header row of the downloadable template, in canonical order. */
export function iracTemplateHeader(): string {
  return Object.values(IRAC_COLUMNS)
    .map((c) => c.label)
    .join(",");
}
