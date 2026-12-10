import { z } from "zod";
import {
  APPLICATION_TYPES,
  CRITICALITIES,
  DATA_CLASSIFICATIONS,
  HOSTING_TYPES,
} from "@/lib/is-risk-engine";
import { CHECKLIST_RESPONSES } from "@/lib/is-checklist-engine";

/** Optional ISO date ("2026-12-09"); empty string means not set. */
const optionalDate = z
  .union([z.iso.date(), z.literal("")])
  .optional()
  .transform((v) => (v ? new Date(`${v}T00:00:00.000Z`) : null));

const requiredDate = z.iso
  .date("Enter a valid date")
  .transform((v) => new Date(`${v}T00:00:00.000Z`));

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim() : null));

const triState = z.boolean().nullable().optional().default(null);

export const ApplicationSchema = z.object({
  id: z.uuid().optional(),
  appName: z.string().trim().min(2, "Name the application").max(100),
  appType: z.enum(APPLICATION_TYPES),
  vendor: optionalText(100),
  version: optionalText(30),
  hostingType: z.enum(HOSTING_TYPES),
  criticality: z.enum(CRITICALITIES),
  dataClassification: z.enum(DATA_CLASSIFICATIONS).nullable(),
  internetFacing: z.boolean(),
  visitorialRights: z.boolean(),
  slaRef: optionalText(50),
  lastIsAuditDate: optionalDate,
  description: optionalText(2000),
});
export type ApplicationInput = z.input<typeof ApplicationSchema>;

export const VendorAssessmentSchema = z.object({
  id: z.uuid().optional(),
  vendorName: z.string().trim().min(2, "Name the vendor").max(100),
  applicationId: z.uuid().nullable(),
  contractStart: optionalDate,
  contractEnd: optionalDate,
  slaCompliance: z.number().min(0).max(100).nullable(),
  rightToAudit: triState,
  dataLocalised: triState,
  exitPlan: triState,
  bcpTested: triState,
  securityCertified: triState,
  subcontracting: triState,
  nextReviewDate: optionalDate,
  findings: optionalText(4000),
  mitigations: optionalText(4000),
});
export type VendorAssessmentInput = z.input<typeof VendorAssessmentSchema>;

export const DRILL_TYPES = ["FULL_SWITCHOVER", "PARTIAL", "TABLETOP"] as const;

export const PlanDrillSchema = z.object({
  applicationId: z.uuid(),
  drillType: z.enum(DRILL_TYPES),
  scope: optionalText(2000),
  plannedDate: requiredDate,
  rtoTargetMinutes: z.number().int().positive().max(100_000),
  rpoTargetMinutes: z.number().int().min(0).max(100_000),
});
export type PlanDrillInput = z.input<typeof PlanDrillSchema>;

export const RecordDrillSchema = z.object({
  drillId: z.uuid(),
  conductedDate: requiredDate,
  rtoAchievedMinutes: z.number().int().min(0).max(100_000),
  rpoAchievedMinutes: z.number().int().min(0).max(100_000),
  issues: optionalText(4000),
});
export type RecordDrillInput = z.input<typeof RecordDrillSchema>;

export const StartChecklistSchema = z.object({
  engagementId: z.uuid(),
  templateCode: z.string().min(1),
  applicationId: z.uuid().nullable(),
});
export type StartChecklistInput = z.input<typeof StartChecklistSchema>;

export const ChecklistResponseSchema = z.object({
  checklistId: z.uuid(),
  code: z.string().min(1),
  response: z.enum(CHECKLIST_RESPONSES),
  evidence: z.string().max(2000).nullable().optional(),
  remarks: z.string().max(4000).nullable().optional(),
});
export type ChecklistResponseInput = z.input<typeof ChecklistResponseSchema>;

export const RaiseObservationSchema = z.object({
  checklistId: z.uuid(),
  code: z.string().min(1),
});
export type RaiseObservationInput = z.input<typeof RaiseObservationSchema>;

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input.";
}
