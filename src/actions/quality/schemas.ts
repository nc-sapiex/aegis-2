import { z } from "zod";
import { QA_ACTION_STATUSES, QA_RATINGS } from "@/lib/qa-assessment-engine";

export const CreateQaCycleSchema = z.object({
  kind: z.enum(["INTERNAL_ANNUAL", "EXTERNAL_PERIODIC"]),
  fiscalYear: z
    .number()
    .int()
    .min(2000, "Choose a fiscal year")
    .max(2100, "Choose a fiscal year"),
  externalAssessor: z.string().trim().max(200).optional(),
});
export type CreateQaCycleInput = z.infer<typeof CreateQaCycleSchema>;

export const RateQaCriterionSchema = z.object({
  assessmentId: z.string().uuid("Invalid criterion"),
  rating: z.enum(QA_RATINGS),
  evidence: z.string().trim().max(4000).optional(),
  remarks: z.string().trim().max(4000).optional(),
});
export type RateQaCriterionInput = z.infer<typeof RateQaCriterionSchema>;

export const CompleteQaCycleSchema = z.object({
  cycleId: z.string().uuid("Invalid cycle"),
  summary: z.string().trim().max(4000).optional(),
});
export type CompleteQaCycleInput = z.infer<typeof CompleteQaCycleSchema>;

export const CreateQaActionSchema = z.object({
  assessmentId: z.string().uuid("Invalid criterion"),
  title: z
    .string()
    .trim()
    .min(5, "Title must be at least 5 characters")
    .max(300),
  description: z.string().trim().max(4000).optional(),
  ownerId: z.string().uuid("Choose an owner"),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a target date"),
});
export type CreateQaActionInput = z.infer<typeof CreateQaActionSchema>;

export const UpdateQaActionStatusSchema = z.object({
  actionId: z.string().uuid("Invalid action"),
  status: z.enum(QA_ACTION_STATUSES),
  closureNote: z.string().trim().max(4000).optional(),
});
export type UpdateQaActionStatusInput = z.infer<
  typeof UpdateQaActionStatusSchema
>;
