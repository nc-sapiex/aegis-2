/**
 * Continuous auditing rule engine (SDD M10 "Rule-Based Analytics Engine").
 *
 * Pure: evaluates a declarative rule against normalised rows (see
 * ca-data-schemas.ts) and returns matches. No Prisma, no clock — the
 * business date (`asOf`) and any cross-dataset lookup sets come in through
 * the context.
 *
 * Three rule kinds:
 * - row:       flag each row where a condition holds (field comparisons,
 *              thresholds, date gaps, round amounts, after-hours, lookups).
 * - duplicate: flag groups of rows sharing key fields (same PAN on several
 *              customers, cash over limit on 3+ days, override counts).
 * - split:     same-day split detection — several rows for one group on one
 *              date, each under a threshold, together at or above it.
 */
import { z } from "zod";
import {
  CA_DOMAIN_SCHEMAS,
  CA_DOMAINS,
  type CaDomain,
  type CaRow,
  type CaValue,
} from "./ca-data-schemas";

// ─── Definition types ────────────────────────────────────────────────────────

export type CaCompareOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte";

export type CaCondition =
  | {
      op: CaCompareOp;
      field: string;
      value?: string | number | boolean;
      /** Compare against another field of the same row instead of a constant. */
      valueField?: string;
    }
  | { op: "in" | "notIn"; field: string; values: (string | number)[] }
  | { op: "between"; field: string; min: number; max: number }
  | { op: "blank" | "notBlank"; field: string }
  | {
      op: "dateGap";
      /** Earlier date field. */
      from: string;
      /** Later date field; omitted means the dataset's as-of date. */
      to?: string;
      cmp: "gt" | "gte" | "lt" | "lte";
      days: number;
    }
  | { op: "roundAmount"; field: string; multiple: number; min?: number }
  | {
      op: "afterHours";
      /** Time field ("HH:MM"). */
      field: string;
      start: string;
      end: string;
    }
  | {
      op: "inLookup" | "notInLookup";
      field: string;
      /** "<DOMAIN>.<field>", e.g. "STAFF.accountNo". */
      lookup: string;
    }
  | { op: "all" | "any"; conditions: CaCondition[] }
  | { op: "not"; condition: CaCondition };

export type CaRuleDefinition =
  | { kind: "row"; when: CaCondition }
  | {
      kind: "duplicate";
      where?: CaCondition;
      keys: string[];
      minCount: number;
      sumField?: string;
      minSum?: number;
    }
  | {
      kind: "split";
      where?: CaCondition;
      groupBy: string[];
      dateField: string;
      amountField: string;
      threshold: number;
      minCount: number;
    };

// ─── Zod schema (rule editor and pack install validate through this) ────────

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const scalar = z.union([z.string(), z.number(), z.boolean()]);

export const CaConditionSchema: z.ZodType<CaCondition> = z.lazy(() =>
  z.union([
    z
      .object({
        op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte"]),
        field: z.string().min(1),
        value: scalar.optional(),
        valueField: z.string().min(1).optional(),
      })
      .refine((c) => (c.value === undefined) !== (c.valueField === undefined), {
        message: "A comparison needs exactly one of value or valueField",
      }),
    z.object({
      op: z.enum(["in", "notIn"]),
      field: z.string().min(1),
      values: z.array(z.union([z.string(), z.number()])).min(1),
    }),
    z
      .object({
        op: z.literal("between"),
        field: z.string().min(1),
        min: z.number(),
        max: z.number(),
      })
      .refine((c) => c.min <= c.max, { message: "min must not exceed max" }),
    z.object({
      op: z.enum(["blank", "notBlank"]),
      field: z.string().min(1),
    }),
    z.object({
      op: z.literal("dateGap"),
      from: z.string().min(1),
      to: z.string().min(1).optional(),
      cmp: z.enum(["gt", "gte", "lt", "lte"]),
      days: z.number().int().min(0),
    }),
    z.object({
      op: z.literal("roundAmount"),
      field: z.string().min(1),
      multiple: z.number().positive(),
      min: z.number().optional(),
    }),
    z.object({
      op: z.literal("afterHours"),
      field: z.string().min(1),
      start: z.string().regex(HHMM, "start must be HH:MM"),
      end: z.string().regex(HHMM, "end must be HH:MM"),
    }),
    z.object({
      op: z.enum(["inLookup", "notInLookup"]),
      field: z.string().min(1),
      lookup: z.string().regex(/^[A-Z_]+\.\w+$/, "lookup must be DOMAIN.field"),
    }),
    z.object({
      op: z.enum(["all", "any"]),
      conditions: z.array(CaConditionSchema).min(1),
    }),
    z.object({ op: z.literal("not"), condition: CaConditionSchema }),
  ]),
);

export const CaRuleDefinitionSchema: z.ZodType<CaRuleDefinition> =
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("row"), when: CaConditionSchema }),
    z.object({
      kind: z.literal("duplicate"),
      where: CaConditionSchema.optional(),
      keys: z.array(z.string().min(1)).min(1),
      minCount: z.number().int().min(2),
      sumField: z.string().min(1).optional(),
      minSum: z.number().optional(),
    }),
    z.object({
      kind: z.literal("split"),
      where: CaConditionSchema.optional(),
      groupBy: z.array(z.string().min(1)).min(1),
      dateField: z.string().min(1),
      amountField: z.string().min(1),
      threshold: z.number().positive(),
      minCount: z.number().int().min(2),
    }),
  ]);

// ─── Static analysis of a definition ─────────────────────────────────────────

function conditionFields(c: CaCondition, out: Set<string>) {
  switch (c.op) {
    case "all":
    case "any":
      c.conditions.forEach((x) => conditionFields(x, out));
      return;
    case "not":
      conditionFields(c.condition, out);
      return;
    case "dateGap":
      out.add(c.from);
      if (c.to) out.add(c.to);
      return;
    default:
      out.add(c.field);
      if ("valueField" in c && c.valueField) out.add(c.valueField);
  }
}

/** Every row field a definition reads, in first-seen order. */
export function referencedFields(def: CaRuleDefinition): string[] {
  const out = new Set<string>();
  if (def.kind === "row") conditionFields(def.when, out);
  if (def.kind === "duplicate") {
    if (def.where) conditionFields(def.where, out);
    def.keys.forEach((k) => out.add(k));
    if (def.sumField) out.add(def.sumField);
  }
  if (def.kind === "split") {
    if (def.where) conditionFields(def.where, out);
    def.groupBy.forEach((k) => out.add(k));
    out.add(def.dateField);
    out.add(def.amountField);
  }
  return [...out];
}

function conditionLookups(c: CaCondition, out: Set<string>) {
  if (c.op === "all" || c.op === "any")
    c.conditions.forEach((x) => conditionLookups(x, out));
  else if (c.op === "not") conditionLookups(c.condition, out);
  else if (c.op === "inLookup" || c.op === "notInLookup") out.add(c.lookup);
}

/** Lookup names ("DOMAIN.field") a definition needs in its context. */
export function referencedLookups(def: CaRuleDefinition): string[] {
  const out = new Set<string>();
  if (def.kind === "row") conditionLookups(def.when, out);
  else if (def.where) conditionLookups(def.where, out);
  return [...out];
}

/** Fields or lookups a definition names that its domain does not declare. */
export function checkRuleAgainstSchema(
  def: CaRuleDefinition,
  domain: CaDomain,
): string[] {
  const declared = new Set(CA_DOMAIN_SCHEMAS[domain].columns.map((c) => c.key));
  const errors = referencedFields(def)
    .filter((f) => !declared.has(f))
    .map((f) => `Unknown ${domain} field "${f}"`);
  for (const lookup of referencedLookups(def)) {
    const [d, field] = lookup.split(".");
    if (!(CA_DOMAINS as readonly string[]).includes(d)) {
      errors.push(`Unknown lookup domain "${d}"`);
      continue;
    }
    const cols = CA_DOMAIN_SCHEMAS[d as CaDomain].columns.map((c) => c.key);
    if (!cols.includes(field)) errors.push(`Unknown ${d} field "${field}"`);
  }
  return errors;
}

// ─── Evaluation ──────────────────────────────────────────────────────────────

export interface EngineRow {
  rowKey: string;
  branchCode: string | null;
  data: CaRow;
}

export interface EngineContext {
  /** Business date of the dataset, "YYYY-MM-DD". */
  asOf: string;
  /** Cross-dataset value sets keyed "DOMAIN.field". */
  lookups: Record<string, ReadonlySet<string>>;
}

export interface RuleMatch {
  /** Stable identity of this hit within its rule; re-runs dedupe on it. */
  fingerprint: string;
  /** Human row reference: the row key, or the group's keys. */
  rowRef: string;
  branchCode: string | null;
  rowKeys: string[];
  detail: Record<string, CaValue | CaValue[] | number>;
}

const DAY_MS = 86_400_000;

function ymdToUtc(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Whole days from `from` to `to` (both "YYYY-MM-DD"); null when either is not a date. */
export function daysBetween(from: string, to: string): number | null {
  const a = ymdToUtc(from);
  const b = ymdToUtc(to);
  if (a === null || b === null) return null;
  return Math.round((b - a) / DAY_MS);
}

function minutesOf(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function isBlank(v: CaValue | undefined): boolean {
  return v === null || v === undefined || v === "";
}

function compare(
  a: CaValue | undefined,
  op: CaCompareOp,
  b: CaValue | undefined,
): boolean {
  if (isBlank(a) || isBlank(b)) return false;
  if (typeof a === "number" && typeof b === "number") {
    switch (op) {
      case "eq":
        return a === b;
      case "neq":
        return a !== b;
      case "gt":
        return a > b;
      case "gte":
        return a >= b;
      case "lt":
        return a < b;
      case "lte":
        return a <= b;
    }
  }
  if (typeof a === "boolean" || typeof b === "boolean") {
    if (op === "eq") return a === b;
    if (op === "neq") return a !== b;
    return false;
  }
  // Strings: case-insensitive equality; dates ("YYYY-MM-DD") and times
  // ("HH:MM") order correctly as strings.
  const sa = String(a).toUpperCase();
  const sb = String(b).toUpperCase();
  switch (op) {
    case "eq":
      return sa === sb;
    case "neq":
      return sa !== sb;
    case "gt":
      return sa > sb;
    case "gte":
      return sa >= sb;
    case "lt":
      return sa < sb;
    case "lte":
      return sa <= sb;
  }
}

function cmpNumber(a: number, cmp: "gt" | "gte" | "lt" | "lte", b: number) {
  return compare(a, cmp, b);
}

export function evaluateCondition(
  c: CaCondition,
  row: CaRow,
  ctx: EngineContext,
): boolean {
  switch (c.op) {
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const rhs = c.valueField !== undefined ? row[c.valueField] : c.value;
      return compare(row[c.field], c.op, rhs);
    }
    case "in":
    case "notIn": {
      const v = row[c.field];
      if (isBlank(v)) return false;
      const hit = c.values.some((x) => compare(v, "eq", x));
      return c.op === "in" ? hit : !hit;
    }
    case "between": {
      const v = row[c.field];
      return typeof v === "number" && v >= c.min && v <= c.max;
    }
    case "blank":
      return isBlank(row[c.field]);
    case "notBlank":
      return !isBlank(row[c.field]);
    case "dateGap": {
      const from = row[c.from];
      const to = c.to ? row[c.to] : ctx.asOf;
      if (typeof from !== "string" || typeof to !== "string") return false;
      const gap = daysBetween(from, to);
      return gap !== null && cmpNumber(gap, c.cmp, c.days);
    }
    case "roundAmount": {
      const v = row[c.field];
      if (typeof v !== "number" || v === 0) return false;
      if (c.min !== undefined && Math.abs(v) < c.min) return false;
      return Math.abs(v) % c.multiple === 0;
    }
    case "afterHours": {
      const v = row[c.field];
      if (typeof v !== "string") return false;
      const t = minutesOf(v);
      const start = minutesOf(c.start);
      const end = minutesOf(c.end);
      if (t === null || start === null || end === null) return false;
      return t < start || t >= end;
    }
    case "inLookup":
    case "notInLookup": {
      const v = row[c.field];
      if (isBlank(v)) return false;
      const set = ctx.lookups[c.lookup];
      // A missing lookup dataset proves nothing either way: no match.
      if (!set) return false;
      const hit = set.has(String(v).toUpperCase());
      return c.op === "inLookup" ? hit : !hit;
    }
    case "all":
      return c.conditions.every((x) => evaluateCondition(x, row, ctx));
    case "any":
      return c.conditions.some((x) => evaluateCondition(x, row, ctx));
    case "not":
      return !evaluateCondition(c.condition, row, ctx);
  }
}

/**
 * Merge the uploads that make up one domain's current dataset. `uploads` is
 * newest first; a row key seen in a newer upload shadows older copies.
 */
export function mergeCurrentRows(
  uploads: { uploadId: string; rows: EngineRow[] }[],
): { rows: EngineRow[]; uploadOf: Map<string, string> } {
  const uploadOf = new Map<string, string>();
  const rows: EngineRow[] = [];
  for (const u of uploads) {
    for (const r of u.rows) {
      if (uploadOf.has(r.rowKey)) continue;
      uploadOf.set(r.rowKey, u.uploadId);
      rows.push(r);
    }
  }
  return { rows, uploadOf };
}

/** Build a lookup set from one field of a dataset (upper-cased, blanks dropped). */
export function buildLookup(
  rows: { data: CaRow }[],
  field: string,
): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    const v = r.data[field];
    if (!isBlank(v)) out.add(String(v).toUpperCase());
  }
  return out;
}

function pick(row: CaRow, fields: string[]): Record<string, CaValue> {
  const out: Record<string, CaValue> = {};
  for (const f of fields) out[f] = row[f] ?? null;
  return out;
}

function groupKey(row: CaRow, keys: string[]): string | null {
  const parts: string[] = [];
  for (const k of keys) {
    const v = row[k];
    if (isBlank(v)) return null;
    parts.push(String(v).toUpperCase());
  }
  return parts.join("|");
}

function commonBranch(rows: EngineRow[]): string | null {
  const first = rows[0]?.branchCode ?? null;
  return rows.every((r) => r.branchCode === first) ? first : null;
}

function describeGroup(rows: EngineRow[]): string {
  const keys = rows.map((r) => r.rowKey);
  const shown = keys.slice(0, 5).join(", ");
  return keys.length > 5 ? `${shown} +${keys.length - 5} more` : shown;
}

/** Evaluate one rule over a dataset. Matches come back in row order. */
export function evaluateRule(
  def: CaRuleDefinition,
  rows: EngineRow[],
  ctx: EngineContext,
): RuleMatch[] {
  const fields = referencedFields(def);

  if (def.kind === "row") {
    return rows
      .filter((r) => evaluateCondition(def.when, r.data, ctx))
      .map((r) => ({
        fingerprint: `row:${r.rowKey}`,
        rowRef: r.rowKey,
        branchCode: r.branchCode,
        rowKeys: [r.rowKey],
        detail: pick(r.data, fields),
      }));
  }

  const eligible = def.where
    ? rows.filter((r) => evaluateCondition(def.where!, r.data, ctx))
    : rows;

  if (def.kind === "duplicate") {
    const groups = new Map<string, EngineRow[]>();
    for (const r of eligible) {
      const key = groupKey(r.data, def.keys);
      if (key === null) continue;
      const g = groups.get(key);
      if (g) g.push(r);
      else groups.set(key, [r]);
    }
    const out: RuleMatch[] = [];
    for (const [key, g] of groups) {
      if (g.length < def.minCount) continue;
      const sum = def.sumField
        ? g.reduce((s, r) => {
            const v = r.data[def.sumField!];
            return s + (typeof v === "number" ? v : 0);
          }, 0)
        : undefined;
      if (def.minSum !== undefined && (sum ?? 0) < def.minSum) continue;
      out.push({
        fingerprint: `dup:${key}`,
        rowRef: describeGroup(g),
        branchCode: commonBranch(g),
        rowKeys: g.map((r) => r.rowKey),
        detail: {
          ...pick(g[0].data, def.keys),
          count: g.length,
          ...(sum !== undefined ? { sum } : {}),
        },
      });
    }
    return out;
  }

  // split
  const groups = new Map<string, EngineRow[]>();
  for (const r of eligible) {
    const amount = r.data[def.amountField];
    if (typeof amount !== "number" || amount >= def.threshold) continue;
    const key = groupKey(r.data, [...def.groupBy, def.dateField]);
    if (key === null) continue;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const out: RuleMatch[] = [];
  for (const [key, g] of groups) {
    if (g.length < def.minCount) continue;
    const sum = g.reduce((s, r) => s + (r.data[def.amountField] as number), 0);
    if (sum < def.threshold) continue;
    out.push({
      fingerprint: `split:${key}`,
      rowRef: describeGroup(g),
      branchCode: commonBranch(g),
      rowKeys: g.map((r) => r.rowKey),
      detail: {
        ...pick(g[0].data, [...def.groupBy, def.dateField]),
        count: g.length,
        sum,
        threshold: def.threshold,
      },
    });
  }
  return out;
}
