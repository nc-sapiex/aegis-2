import { z } from "zod";
import {
  ChecklistSchema,
  SCOPE_AREAS,
  isIsoDate,
} from "@/lib/concurrent-audit-engine";

const isoDate = z
  .string()
  .refine(isIsoDate, "Enter a date as YYYY-MM-DD")
  .describe("ISO calendar date");

export const SaveTemplateSchema = z.object({
  templateId: z.string().uuid().optional(),
  scopeArea: z.enum(SCOPE_AREAS),
  name: z.string().trim().min(1, "Name is required").max(100),
  description: z.string().trim().max(1000).nullable(),
  isActive: z.boolean(),
  checkpoints: ChecklistSchema,
});
export type SaveTemplateInput = z.infer<typeof SaveTemplateSchema>;

export const SaveAssignmentSchema = z
  .object({
    assignmentId: z.string().uuid().optional(),
    auditorId: z.string().uuid("Choose a concurrent auditor"),
    firmName: z.string().trim().max(150).nullable(),
    firmRegistrationNo: z.string().trim().max(30).nullable(),
    branchId: z.string().uuid().nullable(),
    hoFunction: z.string().trim().max(100).nullable(),
    periodicity: z.enum(["WEEKLY", "MONTHLY"]),
    templateIds: z
      .array(z.string().uuid())
      .min(1, "Choose at least one scope template"),
    startDate: isoDate,
    endDate: isoDate.nullable(),
  })
  .refine((v) => Boolean(v.branchId) !== Boolean(v.hoFunction), {
    message: "Choose a branch or name an HO function, not both",
    path: ["branchId"],
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });
export type SaveAssignmentInput = z.infer<typeof SaveAssignmentSchema>;

export const SaveEntrySchema = z.object({
  assignmentId: z.string().uuid(),
  periodStart: isoDate,
  templateId: z.string().uuid(),
  checkpointCode: z.string().min(1).max(20),
  status: z.enum(["SATISFACTORY", "EXCEPTION", "SERIOUS_IRREGULARITY"]),
  amount: z.number().nullable(),
  remarks: z.string().max(4000).nullable(),
});
export type SaveEntryInput = z.infer<typeof SaveEntrySchema>;

export const PeriodRefSchema = z.object({
  assignmentId: z.string().uuid(),
  periodStart: isoDate,
});
export type PeriodRefInput = z.infer<typeof PeriodRefSchema>;

export const LinkEntrySchema = z.object({
  entryId: z.string().uuid(),
  observationId: z.string().uuid().nullable(),
});
export type LinkEntryInput = z.infer<typeof LinkEntrySchema>;

export interface LinkSuggestionView {
  observationId: string;
  title: string;
  status: string;
  score: number;
  reasons: string[];
}

export interface SaveEntryResult {
  entryId: string;
  escalated: boolean;
  suggestions: LinkSuggestionView[];
}
