/**
 * RBI Inspection Support Pack (SDD p69): the nine report components, the
 * section shapes a component provider returns, and the pure transforms the
 * PDF and XLSX writers share.
 *
 * Pure: no Prisma, no clock. Data loading lives in
 * src/data-access/inspection-pack/, where each module registers a provider
 * for its component (registerInspectionComponentProvider). A component with
 * no registered provider, or whose module flag is off, renders a
 * "data source not enabled" section instead of being dropped, so the pack
 * always has all nine components in SDD order.
 */

import type { ModuleFlag } from "@/lib/module-flags";

export const INSPECTION_COMPONENT_IDS = [
  "ANNUAL_PLAN",
  "SERIOUS_FINDINGS",
  "IRAC_DEVIATIONS",
  "INVESTMENT_INTERBANK",
  "CONCURRENT_AUDIT",
  "RBI_FOLLOW_UP",
  "HOUSEKEEPING",
  "ACB_MEETINGS",
  "POLICY_REVIEW",
] as const;

export type InspectionComponentId = (typeof INSPECTION_COMPONENT_IDS)[number];

export interface InspectionComponentDef {
  id: InspectionComponentId;
  /** 1-based position in the SDD table. */
  order: number;
  title: string;
  /** SDD "Data Source" column. */
  dataSource: string;
  /** SDD "Content" column. */
  content: string;
  /** The AEGIS module that owns the data, by display name. */
  moduleName: string;
}

export const INSPECTION_COMPONENTS: readonly InspectionComponentDef[] = [
  {
    id: "ANNUAL_PLAN",
    order: 1,
    title: "Annual Internal Audit Plan Summary",
    dataSource: "Annual audit plans, audit universe",
    content:
      "Planned vs completed audits by type, with deviation explanations; branch coverage and RBIA ratings.",
    moduleName: "Audit planning (core)",
  },
  {
    id: "SERIOUS_FINDINGS",
    order: 2,
    title: "Serious & Long-Pending Findings",
    dataSource: "Issues (severity critical/high, age > 90 days)",
    content:
      "All high-severity open findings with ageing, owner and remediation status.",
    moduleName: "Findings and compliance (core)",
  },
  {
    id: "IRAC_DEVIATIONS",
    order: 3,
    title: "IRAC & Provisioning Deviations",
    dataSource: "IRAC computed positions",
    content:
      "Branch-wise summary of classification and provisioning mismatches.",
    moduleName: "IRAC & provisioning",
  },
  {
    id: "INVESTMENT_INTERBANK",
    order: 4,
    title: "Investment & Inter-bank Compliance",
    dataSource: "Treasury audit module, inter-bank exposure",
    content:
      "Non-SLR cap compliance, broker volume analysis, inter-bank limit adherence.",
    moduleName: "Investment & treasury",
  },
  {
    id: "CONCURRENT_AUDIT",
    order: 5,
    title: "Concurrent Audit Summary",
    dataSource: "Concurrent audit observations",
    content: "Trend of concurrent audit findings by category and severity.",
    moduleName: "Concurrent audit",
  },
  {
    id: "RBI_FOLLOW_UP",
    order: 6,
    title: "Follow-up on Previous RBI Observations",
    dataSource: "Regulatory observations, issues",
    content:
      "Para-by-para status of previous RBI inspection findings with ATR evidence.",
    moduleName: "Regulatory observation hub",
  },
  {
    id: "HOUSEKEEPING",
    order: 7,
    title: "Housekeeping Health Summary",
    dataSource: "Housekeeping metrics",
    content:
      "Branch-wise reconciliation status, suspense/sundry ageing, clearing differences.",
    moduleName: "Risk MIS",
  },
  {
    id: "ACB_MEETINGS",
    order: 8,
    title: "ACB Meeting Records",
    dataSource: "Committee meetings",
    content: "Dates, attendance, key decisions, reports reviewed.",
    moduleName: "ACB/Board governance",
  },
  {
    id: "POLICY_REVIEW",
    order: 9,
    title: "Policy Review Status",
    dataSource: "Policy documents",
    content: "All key policies with last review date and next due date.",
    moduleName: "ACB/Board governance",
  },
];

// ─── Sections ──────────────────────────────────────────────────────────────

export type PackCell = string | number | null;

export interface PackColumn {
  key: string;
  header: string;
  align?: "left" | "right";
}

export type PackSection =
  | { kind: "facts"; title: string; facts: { label: string; value: string }[] }
  | {
      kind: "table";
      title: string;
      columns: PackColumn[];
      rows: Record<string, PackCell>[];
      emptyText: string;
    }
  | { kind: "note"; text: string };

export type ComponentStatus = "READY" | "NOT_ENABLED" | "ERROR";

export interface PackComponent {
  def: InspectionComponentDef;
  status: ComponentStatus;
  sections: PackSection[];
}

export interface InspectionPack {
  bankName: string;
  fiscalYearLabel: string;
  asOfLabel: string;
  generatedAtLabel: string;
  components: PackComponent[];
}

// ─── Status ────────────────────────────────────────────────────────────────

export interface ProviderAvailability {
  /** The provider's module flag, or null for core data. */
  requiredFlag: ModuleFlag | null;
  /**
   * Higher wins among providers whose flag is on. A module that supersedes a
   * core source (e.g. the issues register over audit observations for
   * component 2) registers with a higher priority; while its flag is off the
   * core provider still serves.
   */
  priority: number;
}

export type ComponentPlan =
  | { status: "LOAD"; providerIndex: number }
  | { status: "NOT_ENABLED"; reason: string };

/**
 * Pick the provider to load for a component, or say why it is not enabled.
 * `providers` are the ones registered for this component, in any order.
 */
export function planComponent(
  def: InspectionComponentDef,
  providers: readonly ProviderAvailability[],
  enabledFlags: ReadonlySet<string>,
): ComponentPlan {
  if (providers.length === 0) {
    return {
      status: "NOT_ENABLED",
      reason: `Data source not enabled. The ${def.moduleName} module is not yet available in AEGIS, so this component has no data. Attach the bank's own working papers for this section.`,
    };
  }
  let best = -1;
  providers.forEach((p, i) => {
    const on = p.requiredFlag === null || enabledFlags.has(p.requiredFlag);
    if (on && (best === -1 || p.priority > providers[best].priority)) best = i;
  });
  if (best === -1) {
    return {
      status: "NOT_ENABLED",
      reason: `Data source not enabled. The ${def.moduleName} module is not turned on for this bank.`,
    };
  }
  return { status: "LOAD", providerIndex: best };
}

export function notEnabledComponent(
  def: InspectionComponentDef,
  reason: string,
): PackComponent {
  return {
    def,
    status: "NOT_ENABLED",
    sections: [{ kind: "note", text: reason }],
  };
}

export function errorComponent(def: InspectionComponentDef): PackComponent {
  return {
    def,
    status: "ERROR",
    sections: [
      {
        kind: "note",
        text: "This component could not be generated. Try again; if it keeps failing, report it to the administrator.",
      },
    ],
  };
}

export function statusLabel(status: ComponentStatus): string {
  if (status === "READY") return "Ready";
  if (status === "NOT_ENABLED") return "Data source not enabled";
  return "Failed";
}

// ─── XLSX shape ────────────────────────────────────────────────────────────

export interface SheetData {
  name: string;
  rows: PackCell[][];
}

/** Excel forbids : \ / ? * [ ] in sheet names and caps them at 31 characters. */
export function sheetName(order: number, title: string): string {
  const clean = title
    .replace(/[:\\/?*[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${order}. ${clean}`.slice(0, 31).trim();
}

/**
 * One contents sheet, then one sheet per component. Sections stack down the
 * sheet: a title row, then facts as label/value pairs or a header row and
 * data rows, then a blank row.
 */
export function packToSheets(pack: InspectionPack): SheetData[] {
  const contents: PackCell[][] = [
    [pack.bankName],
    [`RBI Inspection Support Pack — FY ${pack.fiscalYearLabel}`],
    [`Position as of ${pack.asOfLabel}; generated ${pack.generatedAtLabel}`],
    [],
    ["#", "Component", "Status", "Data source"],
    ...pack.components.map((c) => [
      c.def.order,
      c.def.title,
      statusLabel(c.status),
      c.def.dataSource,
    ]),
  ];
  const sheets: SheetData[] = [{ name: "Contents", rows: contents }];

  for (const c of pack.components) {
    const rows: PackCell[][] = [
      [`${c.def.order}. ${c.def.title}`],
      [c.def.content],
      [`Status: ${statusLabel(c.status)}`],
      [],
    ];
    for (const s of c.sections) {
      if (s.kind === "note") {
        rows.push([s.text], []);
      } else if (s.kind === "facts") {
        rows.push([s.title]);
        for (const f of s.facts) rows.push([f.label, f.value]);
        rows.push([]);
      } else {
        rows.push([s.title]);
        rows.push(s.columns.map((col) => col.header));
        if (s.rows.length === 0) rows.push([s.emptyText]);
        for (const r of s.rows)
          rows.push(s.columns.map((col) => r[col.key] ?? null));
        rows.push([]);
      }
    }
    sheets.push({ name: sheetName(c.def.order, c.def.title), rows });
  }
  return sheets;
}

/** "rbi-inspection-pack-fy2026-27-2026-12-09" — the stem for every file in the bundle. */
export function packFileStem(fiscalYear: number, asOfIso: string): string {
  return `rbi-inspection-pack-fy${fiscalYear}-${String(fiscalYear + 1).slice(2)}-${asOfIso.slice(0, 10)}`;
}
