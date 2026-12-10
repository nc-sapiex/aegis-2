/**
 * Zod schemas for the M16 IRAC server actions.
 */
import { z } from "zod";
import { isIsoDate } from "@/lib/irac-engine";

export const ImportIracLoansSchema = z.object({
  asOnDate: z
    .string()
    .refine(isIsoDate, "Enter the as-on date as a calendar date."),
  fileName: z.string().trim().min(1, "File name is required.").max(255),
  csvText: z
    .string()
    .min(1, "The file is empty.")
    .max(4_500_000, "The file is larger than 4.5 MB. Split it by branch."),
});
export type ImportIracLoansInput = z.infer<typeof ImportIracLoansSchema>;

export const RunIracSchema = z.object({
  importId: z.string().uuid("Invalid import."),
});
export type RunIracInput = z.infer<typeof RunIracSchema>;

export const PublishIracParametersSchema = z.object({
  parameters: z.unknown(),
  note: z
    .string()
    .trim()
    .min(10, "Say what the values were confirmed against (10+ characters).")
    .max(1000),
});
export type PublishIracParametersInput = z.infer<
  typeof PublishIracParametersSchema
>;
