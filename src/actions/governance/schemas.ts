import { z } from "zod";

/**
 * Zod schemas and result type for M20 governance server actions. No
 * "use server": shared by actions and client forms.
 */

export type ActionResult<T> =
  { success: true; data: T } | { success: false; error: string };

export const COMMITTEE_TYPES = [
  "BOARD",
  "ACB",
  "RMC",
  "ALCO",
  "CREDIT",
  "IT_STRATEGY",
  "OTHER",
] as const;

export const COMMITTEE_TYPE_LABELS: Record<
  (typeof COMMITTEE_TYPES)[number],
  string
> = {
  BOARD: "Board of Directors",
  ACB: "Audit Committee of the Board",
  RMC: "Risk Management Committee",
  ALCO: "Asset Liability Committee",
  CREDIT: "Credit Committee",
  IT_STRATEGY: "IT Strategy Committee",
  OTHER: "Other committee",
};

export const MEETING_FREQUENCY_OPTIONS = [
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "ANNUAL",
  "AS_REQUIRED",
] as const;

export const MEMBER_ROLES = [
  "CHAIRMAN",
  "MEMBER",
  "SECRETARY",
  "INVITEE",
] as const;

export const MEETING_STATUSES = [
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
] as const;

export const POLICY_CATEGORIES = [
  "CREDIT",
  "INVESTMENT",
  "AUDIT",
  "RISK",
  "IT",
  "COMPLIANCE",
  "HR",
  "OPERATIONS",
] as const;

export const REVIEW_CATEGORIES = [
  "ASSET_QUALITY",
  "INVESTMENT",
  "AUDIT_FOLLOW_UP",
  "RISK",
  "POLICY",
  "IT_CYBER",
  "FRAUD",
  "OTHER",
] as const;

export const REVIEW_FREQUENCY_OPTIONS = [
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "ANNUAL",
] as const;

const uuid = z.string().uuid();
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date in YYYY-MM-DD form.");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

export const SaveCommitteeSchema = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(2, "Name the committee.").max(120),
  committeeType: z.enum(COMMITTEE_TYPES),
  description: optionalText(2000),
  quorum: z.number().int().min(1).max(50).nullable(),
  meetingFrequency: z.enum(MEETING_FREQUENCY_OPTIONS).nullable(),
  minMeetingsPerYear: z.number().int().min(0).max(52).nullable(),
  compositionRequirements: optionalText(4000),
  isActive: z.boolean().default(true),
});
export type SaveCommitteeInput = z.input<typeof SaveCommitteeSchema>;

export const SaveMemberSchema = z.object({
  committeeId: uuid,
  userId: uuid,
  role: z.enum(MEMBER_ROLES),
  appointedDate: isoDate.nullable(),
  qualificationNotes: optionalText(1000),
  isFinanceExpert: z.boolean().default(false),
});
export type SaveMemberInput = z.input<typeof SaveMemberSchema>;

export const RemoveMemberSchema = z.object({
  committeeId: uuid,
  userId: uuid,
});

export const ScheduleMeetingSchema = z.object({
  committeeId: uuid,
  meetingDate: isoDate,
  title: optionalText(200),
  agendaItems: z.array(z.string().trim().min(1).max(500)).max(60).default([]),
});
export type ScheduleMeetingInput = z.input<typeof ScheduleMeetingSchema>;

export const RecordMinutesSchema = z.object({
  meetingId: uuid,
  status: z.enum(MEETING_STATUSES),
  attendees: z.array(uuid).max(100),
  minutesText: optionalText(50000),
  agendaItems: z.array(z.string().trim().min(1).max(500)).max(60).optional(),
});
export type RecordMinutesInput = z.input<typeof RecordMinutesSchema>;

export const AddDecisionSchema = z.object({
  meetingId: uuid,
  agendaRef: optionalText(20),
  text: z.string().trim().min(3, "Write the decision.").max(4000),
});
export type AddDecisionInput = z.input<typeof AddDecisionSchema>;

export const AddActionItemSchema = z.object({
  meetingId: uuid,
  decisionId: uuid.nullable().optional(),
  description: z.string().trim().min(3, "Describe the action.").max(2000),
  ownerId: uuid.nullable(),
  dueDate: isoDate.nullable(),
});
export type AddActionItemInput = z.input<typeof AddActionItemSchema>;

export const UpdateActionItemSchema = z.object({
  actionItemId: uuid,
  status: z.enum(["OPEN", "DONE", "DROPPED"]),
  completionNote: optionalText(2000),
});
export type UpdateActionItemInput = z.input<typeof UpdateActionItemSchema>;

export const AttachAgendaPackSchema = z.object({ meetingId: uuid });

export const SaveReviewItemSchema = z.object({
  id: uuid.optional(),
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{2,40}$/, "Use capitals, digits and underscores."),
  title: z.string().trim().min(3).max(200),
  category: z.enum(REVIEW_CATEGORIES),
  frequency: z.enum(REVIEW_FREQUENCY_OPTIONS),
  dueDayOffset: z.number().int().min(0).max(180),
  dataSource: optionalText(500),
  committeeId: uuid.nullable(),
  isMandated: z.boolean().default(true),
  isActive: z.boolean().default(true),
});
export type SaveReviewItemInput = z.input<typeof SaveReviewItemSchema>;

export const RecordReviewCompletionSchema = z.object({
  reviewItemId: uuid,
  periodKey: z
    .string()
    .regex(/^\d{4}-(\d{2}|Q[1-4]|H[12]|FY)$/, "Unknown review period."),
  completedAt: isoDate,
  meetingId: uuid.nullable(),
  notes: optionalText(2000),
});
export type RecordReviewCompletionInput = z.input<
  typeof RecordReviewCompletionSchema
>;

export const CreatePolicySchema = z.object({
  name: z.string().trim().min(3, "Name the policy.").max(200),
  category: z.enum(POLICY_CATEGORIES),
  ownerId: uuid.nullable(),
  reviewFrequencyMonths: z.number().int().min(1).max(60),
  summary: optionalText(4000),
});
export type CreatePolicyInput = z.input<typeof CreatePolicySchema>;

export const UpdatePolicySchema = z.object({
  policyId: uuid,
  ownerId: uuid.nullable(),
  category: z.enum(POLICY_CATEGORIES),
  reviewFrequencyMonths: z.number().int().min(1).max(60),
  /** Manual override of the system-calculated next review date. */
  reviewDueDate: isoDate.nullable(),
  summary: optionalText(4000),
});
export type UpdatePolicyInput = z.input<typeof UpdatePolicySchema>;

export const RecordPolicyReviewSchema = z.object({
  policyId: uuid,
  reviewedOn: isoDate,
  boardMinutesRef: optionalText(100),
});
export type RecordPolicyReviewInput = z.input<typeof RecordPolicyReviewSchema>;

/** Fields of the policy-version upload form (FormData, file separate). */
export const PolicyVersionFieldsSchema = z.object({
  policyId: uuid,
  version: z.string().trim().min(1).max(20),
  approvalDate: isoDate,
  effectiveFrom: isoDate,
  boardMinutesRef: optionalText(100),
  changeSummary: optionalText(4000),
});

/** Parse "YYYY-MM-DD" as a UTC calendar day. */
export function parseDay(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}
