/**
 * IRAC parameter versions, stored in Tenant.settings.irac.parameterVersions.
 *
 * Versions are append-only: publishing writes version N+1 and never edits an
 * earlier one, so every IracRun's parameterVersion still names the values it
 * used (the run also snapshots them). Version 0 is the shipped default
 * (DEFAULT_IRAC_PARAMETERS) and is never stored; a tenant that has published
 * nothing runs on version 0 and the UI says the defaults are unconfirmed.
 *
 * Pure: the clock and the publisher come in as arguments.
 */
import { z } from "zod";
import {
  DEFAULT_IRAC_PARAMETERS,
  IRAC_FACILITY_TYPES,
  IRAC_SECTORS,
  type IracParameters,
} from "./irac-engine";

const pct = z.number().min(0).max(100);
const portion = z.object({ securedPct: pct, unsecuredPct: pct }).strict();
const days = z.number().int().min(1).max(3650);
const months = z.number().int().min(1).max(240);

export const iracParametersSchema = z
  .object({
    npaOverdueDays: z
      .object(
        Object.fromEntries(IRAC_FACILITY_TYPES.map((f) => [f, days])) as Record<
          (typeof IRAC_FACILITY_TYPES)[number],
          typeof days
        >,
      )
      .strict(),
    substandardMaxMonths: months,
    doubtfulD1MaxMonths: months,
    doubtfulD2MaxMonths: months,
    lossSecurityErosionPct: pct,
    provisionPct: z
      .object({
        standard: z
          .object(
            Object.fromEntries(IRAC_SECTORS.map((s) => [s, pct])) as Record<
              (typeof IRAC_SECTORS)[number],
              typeof pct
            >,
          )
          .strict(),
        subStandard: portion,
        doubtful1: portion,
        doubtful2: portion,
        doubtful3: portion,
        loss: pct,
      })
      .strict(),
    provisionToleranceRupees: z.number().min(0).max(100000),
    highSeverityShortfallRupees: z.number().min(0),
  })
  .strict()
  .refine((p) => p.doubtfulD2MaxMonths > p.doubtfulD1MaxMonths, {
    message: "The D2 limit must be longer than the D1 limit.",
    path: ["doubtfulD2MaxMonths"],
  }) satisfies z.ZodType<IracParameters>;

export interface IracParameterVersion {
  version: number;
  publishedAt: string; // ISO timestamp
  publishedById: string;
  note: string;
  parameters: IracParameters;
}

export interface CurrentIracParameters {
  version: number;
  parameters: IracParameters;
  /** True when no bank-confirmed version exists (version 0, shipped defaults). */
  isDefault: boolean;
  publishedAt: string | null;
  note: string | null;
}

const versionSchema = z.object({
  version: z.number().int().min(1),
  publishedAt: z.string(),
  publishedById: z.string(),
  note: z.string(),
  parameters: iracParametersSchema,
});

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Stored versions, oldest first. Malformed entries are dropped rather than
 * thrown on, so a damaged settings blob degrades to the defaults visibly.
 */
export function readIracParameterVersions(
  settings: unknown,
): IracParameterVersion[] {
  const irac = asRecord(asRecord(settings).irac);
  const raw = Array.isArray(irac.parameterVersions)
    ? irac.parameterVersions
    : [];
  return raw
    .map((v) => versionSchema.safeParse(v))
    .filter((r) => r.success)
    .map((r) => r.data as IracParameterVersion)
    .sort((a, b) => a.version - b.version);
}

export function currentIracParameters(
  settings: unknown,
): CurrentIracParameters {
  const versions = readIracParameterVersions(settings);
  const latest = versions.at(-1);
  if (!latest) {
    return {
      version: 0,
      parameters: DEFAULT_IRAC_PARAMETERS,
      isDefault: true,
      publishedAt: null,
      note: null,
    };
  }
  return {
    version: latest.version,
    parameters: latest.parameters,
    isDefault: false,
    publishedAt: latest.publishedAt,
    note: latest.note,
  };
}

/**
 * New settings object with one more parameter version appended. Other
 * settings keys (features, etc.) and earlier versions are kept as they are.
 */
export function appendIracParameterVersion(
  settings: unknown,
  entry: Omit<IracParameterVersion, "version">,
): { settings: Record<string, unknown>; version: number } {
  const base = asRecord(settings);
  const irac = asRecord(base.irac);
  const existing = Array.isArray(irac.parameterVersions)
    ? irac.parameterVersions
    : [];
  const highest = readIracParameterVersions(settings).at(-1)?.version ?? 0;
  const version = highest + 1;
  return {
    version,
    settings: {
      ...base,
      irac: {
        ...irac,
        parameterVersions: [...existing, { version, ...entry }],
      },
    },
  };
}
