/**
 * M18 EDP / IS audit — checklist engine (SDD p.63).
 *
 * Pure: a seeded template becomes the item list of an IsAuditChecklist; each
 * item is answered with a response, evidence and remarks; non-compliant and
 * partial answers are exceptions that may be raised as observations. The same
 * item shape (`question`, `response`, `evidence`, `remarks`) is what
 * /api/reports/gap-analysis reads, so do not rename those keys.
 */

export const CHECKLIST_CATEGORIES = [
  "CBS",
  "CHANNELS",
  "ACCESS_CONTROL",
  "BCP_DR",
  "VENDOR",
  "CHANGE_MGMT",
  "CYBER_SECURITY",
] as const;
export type ChecklistCategory = (typeof CHECKLIST_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<string, string> = {
  CBS: "Core banking system",
  CHANNELS: "Delivery channels",
  ACCESS_CONTROL: "User access management",
  BCP_DR: "BCP and disaster recovery",
  VENDOR: "Vendor and outsourcing",
  CHANGE_MGMT: "Change management",
  CYBER_SECURITY: "Cyber security",
};

export const CHECKLIST_RESPONSES = [
  "COMPLIANT",
  "PARTIAL",
  "NON_COMPLIANT",
  "NOT_APPLICABLE",
] as const;
export type ChecklistResponse = (typeof CHECKLIST_RESPONSES)[number];

export const ITEM_RISK_LEVELS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export type ItemRiskLevel = (typeof ITEM_RISK_LEVELS)[number];

export type ChecklistRating =
  "SATISFACTORY" | "NEEDS_IMPROVEMENT" | "UNSATISFACTORY";

export interface TemplateItem {
  code: string;
  area: string;
  question: string;
  riskLevel: ItemRiskLevel;
}

export interface ChecklistTemplate {
  code: string;
  version: string;
  category: ChecklistCategory;
  name: string;
  description: string;
  reference: string;
  items: TemplateItem[];
}

export interface ChecklistItem extends TemplateItem {
  response: ChecklistResponse | null;
  evidence: string | null;
  remarks: string | null;
  observationId: string | null;
}

export function instantiateItems(template: ChecklistTemplate): ChecklistItem[] {
  return template.items.map((item) => ({
    ...item,
    response: null,
    evidence: null,
    remarks: null,
    observationId: null,
  }));
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * Read stored JSON back into items. Tolerates rows written before the
 * template engine (items keyed by `id`, no risk level) so the gap-analysis
 * export and these pages agree on the same data.
 */
export function parseItems(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r, index) => {
      const response = (CHECKLIST_RESPONSES as readonly string[]).includes(
        r.response as string,
      )
        ? (r.response as ChecklistResponse)
        : null;
      const riskLevel = (ITEM_RISK_LEVELS as readonly string[]).includes(
        r.riskLevel as string,
      )
        ? (r.riskLevel as ItemRiskLevel)
        : "MEDIUM";
      return {
        code: str(r.code) ?? str(r.id) ?? `ITEM-${index + 1}`,
        area: str(r.area) ?? "General",
        question: str(r.question) ?? "Untitled control",
        riskLevel,
        response,
        evidence: str(r.evidence),
        remarks: str(r.remarks),
        observationId: str(r.observationId),
      };
    });
}

export interface ResponseInput {
  response: ChecklistResponse;
  evidence?: string | null;
  remarks?: string | null;
}

export type ApplyResult =
  { ok: true; items: ChecklistItem[] } | { ok: false; error: string };

export function isException(response: ChecklistResponse | null): boolean {
  return response === "NON_COMPLIANT" || response === "PARTIAL";
}

/**
 * Record an answer. Compliant needs evidence; an exception needs remarks
 * describing it; not-applicable needs a reason. Once an observation has been
 * raised from an item it cannot be flipped back to compliant or N/A — the
 * observation is the record now.
 */
export function applyResponse(
  items: ChecklistItem[],
  code: string,
  input: ResponseInput,
): ApplyResult {
  const index = items.findIndex((i) => i.code === code);
  if (index === -1) return { ok: false, error: "Checklist item not found." };
  const current = items[index];
  const evidence = str(input.evidence ?? null);
  const remarks = str(input.remarks ?? null);

  if (input.response === "COMPLIANT" && !evidence) {
    return {
      ok: false,
      error: "Record the evidence seen for a compliant item.",
    };
  }
  if (isException(input.response) && !remarks) {
    return { ok: false, error: "Describe the exception in the remarks." };
  }
  if (input.response === "NOT_APPLICABLE" && !remarks) {
    return { ok: false, error: "Give the reason the item does not apply." };
  }
  if (current.observationId && !isException(input.response)) {
    return {
      ok: false,
      error:
        "An observation has been raised from this item; it stays an exception.",
    };
  }

  const next = items.slice();
  next[index] = { ...current, response: input.response, evidence, remarks };
  return { ok: true, items: next };
}

export function linkObservation(
  items: ChecklistItem[],
  code: string,
  observationId: string,
): ApplyResult {
  const index = items.findIndex((i) => i.code === code);
  if (index === -1) return { ok: false, error: "Checklist item not found." };
  const current = items[index];
  if (!isException(current.response)) {
    return {
      ok: false,
      error: "Only a non-compliant or partial item can be raised.",
    };
  }
  if (current.observationId) {
    return { ok: false, error: "An observation is already raised." };
  }
  const next = items.slice();
  next[index] = { ...current, observationId };
  return { ok: true, items: next };
}

export interface ChecklistSummary {
  total: number;
  answered: number;
  unanswered: number;
  compliant: number;
  partial: number;
  nonCompliant: number;
  notApplicable: number;
  exceptions: number;
  criticalExceptions: number;
  raised: number;
  /** (compliant + ½ partial) / applicable answered; null when none. */
  complianceRate: number | null;
}

export function summarize(items: ChecklistItem[]): ChecklistSummary {
  let compliant = 0;
  let partial = 0;
  let nonCompliant = 0;
  let notApplicable = 0;
  let criticalExceptions = 0;
  let raised = 0;
  for (const item of items) {
    if (item.response === "COMPLIANT") compliant++;
    else if (item.response === "PARTIAL") partial++;
    else if (item.response === "NON_COMPLIANT") nonCompliant++;
    else if (item.response === "NOT_APPLICABLE") notApplicable++;
    if (isException(item.response) && item.riskLevel === "CRITICAL") {
      criticalExceptions++;
    }
    if (item.observationId) raised++;
  }
  const answered = compliant + partial + nonCompliant + notApplicable;
  const applicable = compliant + partial + nonCompliant;
  return {
    total: items.length,
    answered,
    unanswered: items.length - answered,
    compliant,
    partial,
    nonCompliant,
    notApplicable,
    exceptions: partial + nonCompliant,
    criticalExceptions,
    raised,
    complianceRate:
      applicable > 0 ? (compliant + partial / 2) / applicable : null,
  };
}

/**
 * Overall rating of a fully answered checklist; null while any item is open.
 *  - UNSATISFACTORY: a critical control non-compliant, or rate below 60%.
 *  - NEEDS_IMPROVEMENT: rate below 85%, a high control non-compliant, or a
 *    critical control only partly met.
 *  - SATISFACTORY otherwise (including all items N/A).
 */
export function computeRating(items: ChecklistItem[]): ChecklistRating | null {
  const summary = summarize(items);
  if (summary.unanswered > 0) return null;
  const rate = summary.complianceRate ?? 1;
  const nc = (level: ItemRiskLevel) =>
    items.some((i) => i.response === "NON_COMPLIANT" && i.riskLevel === level);
  const criticalPartial = items.some(
    (i) => i.response === "PARTIAL" && i.riskLevel === "CRITICAL",
  );
  if (nc("CRITICAL") || rate < 0.6) return "UNSATISFACTORY";
  if (rate < 0.85 || nc("HIGH") || criticalPartial) return "NEEDS_IMPROVEMENT";
  return "SATISFACTORY";
}

const SEVERITY_ORDER: ItemRiskLevel[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

/** Observation severity for an exception: risk level, one lower if partial. */
export function suggestedSeverity(item: ChecklistItem): ItemRiskLevel {
  if (item.response !== "PARTIAL") return item.riskLevel;
  const i = SEVERITY_ORDER.indexOf(item.riskLevel);
  return SEVERITY_ORDER[Math.max(0, i - 1)];
}

// ─── Gap analysis ───────────────────────────────────────────────────────────

export interface GapInput {
  category: string;
  applicationId: string | null;
  applicationName: string | null;
  items: ChecklistItem[];
}

export interface GapRow {
  key: string;
  label: string;
  checklists: number;
  applicable: number;
  exceptions: number;
  nonCompliant: number;
  partial: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  raised: number;
  complianceRate: number | null;
}

export interface GapAnalysis {
  byDomain: GapRow[];
  byApplication: GapRow[];
  totals: GapRow;
}

function emptyRow(key: string, label: string): GapRow {
  return {
    key,
    label,
    checklists: 0,
    applicable: 0,
    exceptions: 0,
    nonCompliant: 0,
    partial: 0,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    raised: 0,
    complianceRate: null,
  };
}

function accumulate(row: GapRow, items: ChecklistItem[]): void {
  row.checklists++;
  for (const item of items) {
    if (
      item.response === "COMPLIANT" ||
      item.response === "PARTIAL" ||
      item.response === "NON_COMPLIANT"
    ) {
      row.applicable++;
    }
    if (!isException(item.response)) continue;
    row.exceptions++;
    if (item.response === "NON_COMPLIANT") row.nonCompliant++;
    else row.partial++;
    if (item.riskLevel === "CRITICAL") row.critical++;
    else if (item.riskLevel === "HIGH") row.high++;
    else if (item.riskLevel === "MEDIUM") row.medium++;
    else row.low++;
    if (item.observationId) row.raised++;
  }
}

function finish(row: GapRow): GapRow {
  const compliant = row.applicable - row.exceptions;
  return {
    ...row,
    complianceRate:
      row.applicable > 0
        ? (compliant + row.partial / 2) / row.applicable
        : null,
  };
}

const byExceptions = (a: GapRow, b: GapRow) =>
  b.critical - a.critical ||
  b.exceptions - a.exceptions ||
  a.label.localeCompare(b.label);

export function buildGapAnalysis(checklists: GapInput[]): GapAnalysis {
  const domains = new Map<string, GapRow>();
  const apps = new Map<string, GapRow>();
  const totals = emptyRow("ALL", "All checklists");

  for (const cl of checklists) {
    const domain =
      domains.get(cl.category) ??
      emptyRow(cl.category, CATEGORY_LABELS[cl.category] ?? cl.category);
    accumulate(domain, cl.items);
    domains.set(cl.category, domain);

    const appKey = cl.applicationId ?? "NONE";
    const app =
      apps.get(appKey) ??
      emptyRow(appKey, cl.applicationName ?? "No application (bank-wide)");
    accumulate(app, cl.items);
    apps.set(appKey, app);

    accumulate(totals, cl.items);
  }

  return {
    byDomain: [...domains.values()].map(finish).sort(byExceptions),
    byApplication: [...apps.values()].map(finish).sort(byExceptions),
    totals: finish(totals),
  };
}
