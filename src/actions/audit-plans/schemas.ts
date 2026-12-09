import { z } from "zod";

/**
 * Schema for annual audit plan generation.
 *
 * Input:
 * - fiscalYear: FY label in format "YYYY-YY" (e.g., "2025-26")
 * - autoCreateEngagements: false = preview mode, true = commit to database
 */
export const GenerateAnnualPlanSchema = z.object({
  fiscalYear: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Invalid fiscal year format (e.g., 2025-26)"),
  autoCreateEngagements: z.boolean().default(false), // Preview mode by default
});

export type GenerateAnnualPlanInput = z.infer<typeof GenerateAnnualPlanSchema>;

// ─── Annual plan approval (core-cycle gaps §1) ──────────────────────────────

export const AnnualPlanIdSchema = z.object({
  annualPlanId: z.string().uuid("Invalid annual plan ID"),
});

export type AnnualPlanIdInput = z.infer<typeof AnnualPlanIdSchema>;

export const ReturnAnnualPlanSchema = AnnualPlanIdSchema.extend({
  reason: z
    .string()
    .trim()
    .min(1, "Give a reason for returning the plan.")
    .max(2000, "Keep the reason under 2,000 characters."),
});

export type ReturnAnnualPlanInput = z.infer<typeof ReturnAnnualPlanSchema>;

export const RecordBoardApprovalSchema = AnnualPlanIdSchema.extend({
  resolutionRef: z
    .string()
    .trim()
    .min(1, "Enter the ACB resolution reference.")
    .max(200, "Keep the resolution reference under 200 characters."),
  /** yyyy-mm-dd, the date the ACB passed the resolution. */
  resolutionDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date of the ACB resolution."),
});

export type RecordBoardApprovalInput = z.infer<
  typeof RecordBoardApprovalSchema
>;
