import { z } from "zod";
import {
  CONTROL_EFFECTIVENESS,
  KRI_DIRECTIONS,
  RISK_CATEGORIES,
  RISK_STATUSES,
} from "@/lib/risk-register-engine";
import {
  AUDIT_TYPES,
  ENTITY_STATUSES,
  ENTITY_TYPES,
} from "@/lib/audit-universe-engine";
import { DATE_ONLY } from "./authorize";

const rating = z.number().int().min(1).max(5);
const dateOnly = z.string().regex(DATE_ONLY, "Use a date like 2026-12-09");

// ─── Risk register ──────────────────────────────────────────────────────

export const CreateRiskSchema = z.object({
  entityId: z.string().uuid("Choose an auditable entity"),
  riskStatement: z
    .string()
    .trim()
    .min(10, "Describe the risk in at least 10 characters")
    .max(2000),
  riskCategory: z.enum(RISK_CATEGORIES),
  likelihood: rating,
  impact: rating,
  controlEffectiveness: z.enum(CONTROL_EFFECTIVENESS),
  riskOwnerId: z.string().uuid().nullable().optional(),
  mitigationPlan: z.string().trim().max(4000).nullable().optional(),
  nextReviewDue: dateOnly.nullable().optional(),
});
export type CreateRiskInput = z.infer<typeof CreateRiskSchema>;

export const UpdateRiskSchema = CreateRiskSchema.omit({ entityId: true })
  .partial()
  .extend({
    riskId: z.string().uuid(),
    status: z.enum(RISK_STATUSES).optional(),
  });
export type UpdateRiskInput = z.infer<typeof UpdateRiskSchema>;

// ─── KRIs ───────────────────────────────────────────────────────────────

const threshold = z.number().finite().nullable();

export const CreateKriSchema = z.object({
  riskId: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  direction: z.enum(KRI_DIRECTIONS),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY"]),
  thresholdLow: threshold,
  thresholdHigh: threshold,
  currentValue: z.number().finite().nullable().optional(),
});
export type CreateKriInput = z.infer<typeof CreateKriSchema>;

export const UpdateKriThresholdsSchema = z.object({
  kriId: z.string().uuid(),
  direction: z.enum(KRI_DIRECTIONS),
  thresholdLow: threshold,
  thresholdHigh: threshold,
});
export type UpdateKriThresholdsInput = z.infer<
  typeof UpdateKriThresholdsSchema
>;

export const RecordKriValueSchema = z.object({
  kriId: z.string().uuid(),
  value: z.number().finite(),
});
export type RecordKriValueInput = z.infer<typeof RecordKriValueSchema>;

// ─── Risk → engagement linkage ──────────────────────────────────────────

export const THEMATIC_AREAS = [
  "CREDIT",
  "OPERATIONS",
  "COMPLIANCE",
  "IT",
  "GOVERNANCE",
] as const;
export const LINKAGE_TYPES = ["DIRECT", "THEMATIC", "COVERAGE"] as const;

export const LinkRiskSchema = z.object({
  riskId: z.string().uuid(),
  engagementId: z.string().uuid("Choose an engagement"),
  thematicArea: z.enum(THEMATIC_AREAS),
  linkageType: z.enum(LINKAGE_TYPES),
});
export type LinkRiskInput = z.infer<typeof LinkRiskSchema>;

export const UnlinkRiskSchema = z.object({ linkageId: z.string().uuid() });

// ─── Audit universe ─────────────────────────────────────────────────────

export const CreateEntitySchema = z.object({
  entityType: z.enum(ENTITY_TYPES),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(2000).nullable().optional(),
  branchId: z.string().uuid().nullable().optional(),
  recordedScore: z.number().min(1).max(5).nullable().optional(),
  auditTypes: z.array(z.enum(AUDIT_TYPES)).max(AUDIT_TYPES.length).optional(),
});
export type CreateEntityInput = z.infer<typeof CreateEntitySchema>;

export const UpdateEntitySchema = z.object({
  entityId: z.string().uuid(),
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  recordedScore: z.number().min(1).max(5).nullable().optional(),
  status: z.enum(ENTITY_STATUSES).optional(),
});
export type UpdateEntityInput = z.infer<typeof UpdateEntitySchema>;

export const SaveCoverageSchema = z.object({
  entityId: z.string().uuid(),
  auditType: z.enum(AUDIT_TYPES),
  frequencyOverride: z.number().int().min(1).max(60).nullable(),
  surpriseRequired: z.boolean(),
  lastAuditDate: dateOnly.nullable(),
  lastAuditRating: z.string().trim().max(20).nullable().optional(),
});
export type SaveCoverageInput = z.infer<typeof SaveCoverageSchema>;

export const RemoveCoverageSchema = z.object({ coverageId: z.string().uuid() });
