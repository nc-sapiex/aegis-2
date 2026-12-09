import { IRAC_CLASS_LABEL, type IracParameters } from "@/lib/irac-engine";

/** Every editable IRAC parameter, by path, in display order. */
export interface ParameterField {
  path: string[];
  label: string;
  unit: "days" | "months" | "%" | "₹";
  group: string;
}

const FACILITY_LABEL: Record<string, string> = {
  TERM_LOAN: "Term loans",
  CC_OD: "Cash credit / overdraft (out of order)",
  BILLS: "Bills purchased / discounted",
  AGRI_SHORT: "Agriculture, short-duration crops",
  AGRI_LONG: "Agriculture, long-duration crops",
};

const SECTOR_LABEL: Record<string, string> = {
  AGRICULTURE: "Agriculture",
  SME: "SME",
  CRE: "Commercial real estate",
  CRE_RH: "CRE — residential housing",
  HOUSING: "Housing",
  OTHER: "All other",
};

export const PARAMETER_FIELDS: ParameterField[] = [
  ...Object.keys(FACILITY_LABEL).map((f) => ({
    path: ["npaOverdueDays", f],
    label: FACILITY_LABEL[f],
    unit: "days" as const,
    group: "NPA when overdue for more than",
  })),
  {
    path: ["substandardMaxMonths"],
    label: "Sub-standard while NPA for at most",
    unit: "months",
    group: "Age buckets",
  },
  {
    path: ["doubtfulD1MaxMonths"],
    label: "Doubtful D1 while doubtful for at most",
    unit: "months",
    group: "Age buckets",
  },
  {
    path: ["doubtfulD2MaxMonths"],
    label: "Doubtful D2 while doubtful for at most (D3 after)",
    unit: "months",
    group: "Age buckets",
  },
  {
    path: ["lossSecurityErosionPct"],
    label: "Loss when realisable security is below this share of outstanding",
    unit: "%",
    group: "Age buckets",
  },
  ...Object.keys(SECTOR_LABEL).map((s) => ({
    path: ["provisionPct", "standard", s],
    label: SECTOR_LABEL[s],
    unit: "%" as const,
    group: "Standard-asset provision on outstanding",
  })),
  ...(
    [
      ["subStandard", "SUB_STANDARD"],
      ["doubtful1", "DOUBTFUL_1"],
      ["doubtful2", "DOUBTFUL_2"],
      ["doubtful3", "DOUBTFUL_3"],
    ] as const
  ).flatMap(([key, cls]) => [
    {
      path: ["provisionPct", key, "securedPct"],
      label: `${IRAC_CLASS_LABEL[cls]}, secured portion`,
      unit: "%" as const,
      group: "NPA provision",
    },
    {
      path: ["provisionPct", key, "unsecuredPct"],
      label: `${IRAC_CLASS_LABEL[cls]}, unsecured portion`,
      unit: "%" as const,
      group: "NPA provision",
    },
  ]),
  {
    path: ["provisionPct", "loss"],
    label: "Loss, on outstanding",
    unit: "%",
    group: "NPA provision",
  },
  {
    path: ["provisionToleranceRupees"],
    label: "Ignore provision shortfalls up to",
    unit: "₹",
    group: "Exceptions",
  },
  {
    path: ["highSeverityShortfallRupees"],
    label: "A shortfall is High severity from",
    unit: "₹",
    group: "Exceptions",
  },
];

export function getParam(p: IracParameters, path: string[]): number {
  let v: unknown = p;
  for (const k of path) v = (v as Record<string, unknown>)[k];
  return v as number;
}

export function setParam(
  p: IracParameters,
  path: string[],
  value: number,
): IracParameters {
  const next = structuredClone(p);
  let o = next as unknown as Record<string, unknown>;
  for (const k of path.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[path[path.length - 1]] = value;
  return next;
}
