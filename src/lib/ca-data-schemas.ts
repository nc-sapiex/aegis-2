/**
 * Continuous auditing — declared column schemas per data domain, and the
 * data-quality validation that runs on every ingested dataset (SDD M10).
 *
 * Pure: takes header names and raw string rows, returns normalised rows and a
 * DataQualityReport. No Prisma, no clock. Numbers come back as numbers,
 * dates as "YYYY-MM-DD", times as "HH:MM", booleans as booleans, so the rule
 * engine never parses strings.
 */

export const CA_DOMAINS = [
  "DEPOSITS",
  "LOANS",
  "GL",
  "TRANSACTIONS",
  "KYC",
  "STAFF",
] as const;

export type CaDomain = (typeof CA_DOMAINS)[number];

export type CaColumnType =
  "string" | "number" | "date" | "time" | "boolean" | "enum";

export interface CaColumn {
  key: string;
  label: string;
  type: CaColumnType;
  required: boolean;
  /** Extra header spellings accepted for this column (matched case- and punctuation-insensitively). */
  aliases?: string[];
  /** Allowed values for type "enum" (compared upper-cased). */
  values?: string[];
}

export interface CaDomainSchema {
  domain: CaDomain;
  label: string;
  /** What the SDD's source-system table says this feed carries. */
  description: string;
  /** Columns whose values identify a row; duplicates on these are a data-quality failure. */
  rowKey: string[];
  /** Column carrying the branch code, when the domain has one. */
  branchColumn?: string;
  columns: CaColumn[];
}

const ASSET_CLASSES = [
  "STANDARD",
  "SMA0",
  "SMA1",
  "SMA2",
  "SUBSTANDARD",
  "DOUBTFUL",
  "LOSS",
];

export const CA_DOMAIN_SCHEMAS: Record<CaDomain, CaDomainSchema> = {
  DEPOSITS: {
    domain: "DEPOSITS",
    label: "Deposits",
    description: "Account master from the core banking system.",
    rowKey: ["accountNo"],
    branchColumn: "branchCode",
    columns: [
      {
        key: "accountNo",
        label: "Account No",
        type: "string",
        required: true,
        aliases: ["account number", "acct no"],
      },
      {
        key: "customerId",
        label: "Customer ID",
        type: "string",
        required: true,
        aliases: ["cust id", "cif"],
      },
      {
        key: "branchCode",
        label: "Branch Code",
        type: "string",
        required: true,
        aliases: ["branch", "sol id"],
      },
      {
        key: "productType",
        label: "Product Type",
        type: "string",
        required: false,
      },
      { key: "openDate", label: "Open Date", type: "date", required: false },
      { key: "balance", label: "Balance", type: "number", required: true },
      {
        key: "lastTxnDate",
        label: "Last Transaction Date",
        type: "date",
        required: false,
        aliases: ["last txn date"],
      },
      {
        key: "status",
        label: "Status",
        type: "enum",
        required: true,
        values: ["ACTIVE", "DORMANT", "INOPERATIVE", "FROZEN", "CLOSED"],
      },
      { key: "pan", label: "PAN", type: "string", required: false },
      {
        key: "isStaff",
        label: "Staff Account",
        type: "boolean",
        required: false,
      },
    ],
  },
  LOANS: {
    domain: "LOANS",
    label: "Loans",
    description: "Loan lifecycle data from the loan origination system.",
    rowKey: ["accountNo"],
    branchColumn: "branchCode",
    columns: [
      {
        key: "accountNo",
        label: "Account No",
        type: "string",
        required: true,
        aliases: ["loan account no", "account number"],
      },
      {
        key: "branchCode",
        label: "Branch Code",
        type: "string",
        required: true,
        aliases: ["branch"],
      },
      {
        key: "borrowerName",
        label: "Borrower Name",
        type: "string",
        required: true,
        aliases: ["borrower"],
      },
      {
        key: "productType",
        label: "Product Type",
        type: "string",
        required: false,
      },
      {
        key: "sanctionDate",
        label: "Sanction Date",
        type: "date",
        required: true,
      },
      {
        key: "sanctionAmount",
        label: "Sanction Amount",
        type: "number",
        required: true,
      },
      {
        key: "sanctionAuthorityLimit",
        label: "Sanctioning Authority Limit",
        type: "number",
        required: false,
        aliases: ["delegated limit", "authority limit"],
      },
      {
        key: "disbursedAmount",
        label: "Disbursed Amount",
        type: "number",
        required: false,
      },
      {
        key: "outstanding",
        label: "Outstanding",
        type: "number",
        required: true,
        aliases: ["outstanding amount", "balance"],
      },
      { key: "dpd", label: "DPD", type: "number", required: true },
      {
        key: "assetClass",
        label: "Asset Class",
        type: "enum",
        required: true,
        values: ASSET_CLASSES,
      },
      {
        key: "documentationComplete",
        label: "Documentation Complete",
        type: "boolean",
        required: false,
      },
      {
        key: "provisionHeld",
        label: "Provision Held",
        type: "number",
        required: false,
      },
      {
        key: "provisionRequired",
        label: "Provision Required",
        type: "number",
        required: false,
      },
      {
        key: "suitFiledDate",
        label: "Suit Filed Date",
        type: "date",
        required: false,
      },
    ],
  },
  GL: {
    domain: "GL",
    label: "General ledger",
    description: "GL balances and entries: suspense, inter-branch, cash.",
    rowKey: ["entryRef"],
    branchColumn: "branchCode",
    columns: [
      {
        key: "entryRef",
        label: "Entry Ref",
        type: "string",
        required: true,
        aliases: ["reference", "voucher no"],
      },
      {
        key: "branchCode",
        label: "Branch Code",
        type: "string",
        required: true,
        aliases: ["branch"],
      },
      { key: "glCode", label: "GL Code", type: "string", required: true },
      { key: "glName", label: "GL Name", type: "string", required: false },
      {
        key: "entryType",
        label: "Entry Type",
        type: "enum",
        required: true,
        values: [
          "SUSPENSE",
          "SUNDRY",
          "INTER_BRANCH",
          "CASH_BALANCE",
          "PNL",
          "OFF_BALANCE",
          "OTHER",
        ],
      },
      { key: "entryDate", label: "Entry Date", type: "date", required: true },
      { key: "amount", label: "Amount", type: "number", required: true },
      {
        key: "retentionLimit",
        label: "Cash Retention Limit",
        type: "number",
        required: false,
      },
      {
        key: "reconciled",
        label: "Reconciled",
        type: "boolean",
        required: false,
      },
      {
        key: "reversed",
        label: "Reversed",
        type: "boolean",
        required: false,
      },
      {
        key: "approvedBy",
        label: "Approved By",
        type: "string",
        required: false,
      },
      { key: "makerId", label: "Maker ID", type: "string", required: false },
    ],
  },
  TRANSACTIONS: {
    domain: "TRANSACTIONS",
    label: "Transactions",
    description: "Transaction ledger from the core banking system.",
    rowKey: ["txnId"],
    branchColumn: "branchCode",
    columns: [
      {
        key: "txnId",
        label: "Transaction ID",
        type: "string",
        required: true,
        aliases: ["txn id", "tran id"],
      },
      {
        key: "accountNo",
        label: "Account No",
        type: "string",
        required: true,
        aliases: ["account number"],
      },
      {
        key: "branchCode",
        label: "Branch Code",
        type: "string",
        required: true,
        aliases: ["branch"],
      },
      { key: "txnDate", label: "Date", type: "date", required: true },
      { key: "txnTime", label: "Time", type: "time", required: false },
      { key: "amount", label: "Amount", type: "number", required: true },
      {
        key: "txnType",
        label: "Type",
        type: "enum",
        required: true,
        values: ["CREDIT", "DEBIT", "EMI", "REVERSAL"],
      },
      {
        key: "channel",
        label: "Channel",
        type: "enum",
        required: false,
        values: ["CASH", "TRANSFER", "CLEARING", "ATM", "POS", "ONLINE"],
      },
      { key: "makerId", label: "Maker ID", type: "string", required: false },
      {
        key: "checkerId",
        label: "Checker ID",
        type: "string",
        required: false,
      },
      {
        key: "overrideUsed",
        label: "Override Used",
        type: "boolean",
        required: false,
      },
      {
        key: "narration",
        label: "Narration",
        type: "string",
        required: false,
      },
    ],
  },
  KYC: {
    domain: "KYC",
    label: "KYC / AML",
    description: "Customer risk categorisation, PEP flags and KYC dates.",
    rowKey: ["customerId"],
    branchColumn: "branchCode",
    columns: [
      {
        key: "customerId",
        label: "Customer ID",
        type: "string",
        required: true,
        aliases: ["cust id", "cif"],
      },
      {
        key: "branchCode",
        label: "Branch Code",
        type: "string",
        required: true,
        aliases: ["branch"],
      },
      {
        key: "customerName",
        label: "Customer Name",
        type: "string",
        required: false,
      },
      { key: "pan", label: "PAN", type: "string", required: false },
      {
        key: "riskCategory",
        label: "Risk Category",
        type: "enum",
        required: true,
        values: ["LOW", "MEDIUM", "HIGH"],
      },
      { key: "isPep", label: "PEP", type: "boolean", required: false },
      {
        key: "eddCompleted",
        label: "Enhanced DD Completed",
        type: "boolean",
        required: false,
      },
      {
        key: "kycUpdatedDate",
        label: "KYC Updated Date",
        type: "date",
        required: false,
      },
    ],
  },
  STAFF: {
    domain: "STAFF",
    label: "Staff",
    description: "HR and payroll: postings, leave and staff accounts.",
    rowKey: ["employeeId"],
    branchColumn: "branchCode",
    columns: [
      {
        key: "employeeId",
        label: "Employee ID",
        type: "string",
        required: true,
        aliases: ["emp id", "staff id"],
      },
      { key: "name", label: "Name", type: "string", required: true },
      {
        key: "branchCode",
        label: "Branch Code",
        type: "string",
        required: true,
        aliases: ["branch"],
      },
      {
        key: "designation",
        label: "Designation",
        type: "string",
        required: false,
      },
      {
        key: "cbsUserId",
        label: "CBS User ID",
        type: "string",
        required: false,
        aliases: ["user id"],
      },
      {
        key: "accountNo",
        label: "Staff Account No",
        type: "string",
        required: false,
        aliases: ["account no"],
      },
      {
        key: "postingDate",
        label: "Posted Since",
        type: "date",
        required: false,
        aliases: ["posting date"],
      },
      {
        key: "lastLeaveDate",
        label: "Last Leave Date",
        type: "date",
        required: false,
      },
    ],
  },
};

// ─── Normalisation ───────────────────────────────────────────────────────────

export type CaValue = string | number | boolean | null;
export type CaRow = Record<string, CaValue>;

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function headerToken(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function validYmd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2999) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Number from "12,34,567.00", "₹ 5,000", "(1,200)" (negative). Null when not numeric. */
export function parseCaNumber(raw: string): number | null {
  let s = raw.trim().replace(/[₹,\s]/g, "");
  if (/^rs\.?/i.test(s)) s = s.replace(/^rs\.?/i, "");
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return negative ? -n : n;
}

/** "YYYY-MM-DD" from ISO, DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY or DD-MMM-YYYY. */
export function parseCaDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return validYmd(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()];
    return month ? validYmd(Number(m[3]), month, Number(m[1])) : null;
  }
  return null;
}

/** "HH:MM" from "14:05", "14:05:33", "2:05 PM". */
export function parseCaTime(raw: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/.exec(raw.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    const pm = m[3].toLowerCase() === "pm";
    if (h === 12) h = pm ? 12 : 0;
    else if (pm) h += 12;
  }
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

export function parseCaBoolean(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (["y", "yes", "true", "1"].includes(s)) return true;
  if (["n", "no", "false", "0"].includes(s)) return false;
  return null;
}

function normaliseValue(
  column: CaColumn,
  raw: string,
): { ok: true; value: CaValue } | { ok: false } {
  const s = raw.trim();
  if (s === "") return { ok: true, value: null };
  switch (column.type) {
    case "string":
      return { ok: true, value: s };
    case "number": {
      const n = parseCaNumber(s);
      return n === null ? { ok: false } : { ok: true, value: n };
    }
    case "date": {
      const d = parseCaDate(s);
      return d === null ? { ok: false } : { ok: true, value: d };
    }
    case "time": {
      const t = parseCaTime(s);
      return t === null ? { ok: false } : { ok: true, value: t };
    }
    case "boolean": {
      const b = parseCaBoolean(s);
      return b === null ? { ok: false } : { ok: true, value: b };
    }
    case "enum": {
      const v = s.toUpperCase().replace(/[\s-]+/g, "_");
      return column.values?.includes(v)
        ? { ok: true, value: v }
        : { ok: false };
    }
  }
}

// ─── Validation report ───────────────────────────────────────────────────────

export type CaIssueKind = "missing" | "invalid" | "duplicate";

export interface CaRowIssue {
  /** 1-based data row number (header excluded). */
  row: number;
  column: string | null;
  kind: CaIssueKind;
  value?: string;
}

export interface DataQualityReport {
  domain: CaDomain;
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  missingCount: number;
  invalidCount: number;
  duplicateCount: number;
  /** Required columns not found in the header row: the whole file is rejected. */
  missingColumns: string[];
  /** Header names that matched no declared column; ignored. */
  unmappedColumns: string[];
  /** Per declared column: how many values were missing or invalid. */
  columnIssues: Record<string, { missing: number; invalid: number }>;
  /** First issues found, capped at SAMPLE_ISSUE_LIMIT. */
  sampleIssues: CaRowIssue[];
}

export interface ValidatedRow {
  rowNumber: number;
  rowKey: string;
  branchCode: string | null;
  data: CaRow;
}

export interface ValidationResult {
  report: DataQualityReport;
  rows: ValidatedRow[];
}

export const SAMPLE_ISSUE_LIMIT = 50;

/** Map each declared column to the header that supplies it. */
export function mapHeaders(
  schema: CaDomainSchema,
  headers: string[],
): { mapping: Record<string, string>; unmapped: string[] } {
  const byToken = new Map<string, string>();
  for (const h of headers) byToken.set(headerToken(h), h);
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  for (const col of schema.columns) {
    const candidates = [col.key, col.label, ...(col.aliases ?? [])].map(
      headerToken,
    );
    const hit = candidates.map((c) => byToken.get(c)).find(Boolean);
    if (hit && !used.has(hit)) {
      mapping[col.key] = hit;
      used.add(hit);
    }
  }
  return { mapping, unmapped: headers.filter((h) => !used.has(h)) };
}

/**
 * Validate and normalise a parsed dataset against its domain schema.
 *
 * A row is rejected when a required value is missing, any value fails its
 * type, or its row key repeats an earlier row (the first occurrence is kept).
 * Missing required columns reject every row.
 */
export function validateDataset(
  schema: CaDomainSchema,
  headers: string[],
  rawRows: Record<string, string>[],
): ValidationResult {
  const { mapping, unmapped } = mapHeaders(schema, headers);
  const missingColumns = schema.columns
    .filter((c) => c.required && !mapping[c.key])
    .map((c) => c.key);

  const columnIssues: DataQualityReport["columnIssues"] = {};
  for (const c of schema.columns)
    columnIssues[c.key] = { missing: 0, invalid: 0 };

  const sampleIssues: CaRowIssue[] = [];
  const note = (issue: CaRowIssue) => {
    if (sampleIssues.length < SAMPLE_ISSUE_LIMIT) sampleIssues.push(issue);
  };

  let missingCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;
  const rows: ValidatedRow[] = [];
  const seenKeys = new Set<string>();

  if (missingColumns.length === 0) {
    rawRows.forEach((raw, i) => {
      const rowNumber = i + 1;
      const data: CaRow = {};
      let rejected = false;
      for (const col of schema.columns) {
        const header = mapping[col.key];
        const rawValue = header ? (raw[header] ?? "") : "";
        const result = normaliseValue(col, rawValue);
        if (!result.ok) {
          invalidCount++;
          columnIssues[col.key].invalid++;
          note({
            row: rowNumber,
            column: col.key,
            kind: "invalid",
            value: rawValue,
          });
          rejected = true;
          data[col.key] = null;
          continue;
        }
        if (result.value === null && col.required) {
          missingCount++;
          columnIssues[col.key].missing++;
          note({ row: rowNumber, column: col.key, kind: "missing" });
          rejected = true;
        }
        data[col.key] = result.value;
      }
      if (rejected) return;
      const rowKey = schema.rowKey.map((k) => String(data[k])).join("|");
      if (seenKeys.has(rowKey)) {
        duplicateCount++;
        note({
          row: rowNumber,
          column: schema.rowKey.join("+"),
          kind: "duplicate",
          value: rowKey,
        });
        return;
      }
      seenKeys.add(rowKey);
      const branch = schema.branchColumn ? data[schema.branchColumn] : null;
      rows.push({
        rowNumber,
        rowKey,
        branchCode: typeof branch === "string" ? branch : null,
        data,
      });
    });
  }

  return {
    rows,
    report: {
      domain: schema.domain,
      totalRows: rawRows.length,
      validRows: rows.length,
      rejectedRows: rawRows.length - rows.length,
      missingCount,
      invalidCount,
      duplicateCount,
      missingColumns,
      unmappedColumns: unmapped,
      columnIssues,
      sampleIssues,
    },
  };
}

/** Header row of the downloadable CSV template for a domain. */
export function templateHeader(schema: CaDomainSchema): string {
  return schema.columns.map((c) => c.label).join(",");
}
