import { z } from "zod";
import {
  HOUSEKEEPING_MEASURES,
  HOUSEKEEPING_METRIC_TYPES,
} from "@/lib/housekeeping-engine";

const optionalNumber = z.number().finite().nullable().optional();

export const HousekeepingReadingSchema = z.object({
  metricType: z.enum(HOUSEKEEPING_METRIC_TYPES),
  count: optionalNumber,
  amount: optionalNumber,
  ageDays: optionalNumber,
  remarks: z.string().trim().max(2000).nullable().optional(),
});

export const SaveHousekeepingSchema = z.object({
  branchId: z.string().uuid(),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Period must be YYYY-MM"),
  readings: z.array(HousekeepingReadingSchema).min(1).max(20),
});

export const ImportHousekeepingCsvSchema = z.object({
  // ~5000 rows of seven short columns fits well inside 1 MB.
  csv: z.string().min(1, "The file is empty.").max(1_000_000, "File too large"),
});

export const HousekeepingThresholdSchema = z.object({
  metricType: z.enum(HOUSEKEEPING_METRIC_TYPES),
  measure: z.enum(HOUSEKEEPING_MEASURES as unknown as [string, ...string[]]),
  amber: z.number().finite(),
  red: z.number().finite(),
});

export const ResetHousekeepingThresholdSchema =
  HousekeepingThresholdSchema.pick({ metricType: true, measure: true });

export const SaveRegulatoryMetricsSchema = z.object({
  quarter: z.string().regex(/^\d{4}-Q[1-4]$/, "Quarter must look like 2026-Q3"),
  entries: z
    .array(
      z.object({
        metricKey: z.string().min(1).max(64),
        value: z.number().nullable(),
        remarks: z.string().trim().max(2000).nullable().optional(),
      }),
    )
    .min(1)
    .max(100),
});
