import { z } from "zod";
import {
  ISSUE_SEVERITIES,
  ISSUE_SOURCES,
  ISSUE_TYPES,
  MIN_RISK_JUSTIFICATION,
} from "@/lib/issue-state-machine";
import {
  ACTION_PLAN_PRIORITIES,
  MILESTONE_STATUSES,
} from "@/lib/action-plan-engine";

export type IssueActionResult<T> =
  { success: true; data: T } | { success: false; error: string };

/** yyyy-mm-dd from an <input type="date">. */
const DateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date.")
  .transform((s) => new Date(`${s}T00:00:00.000Z`))
  .refine((d) => !Number.isNaN(d.getTime()), "Enter a valid date.");

const OptionalUuid = z
  .string()
  .uuid()
  .nullish()
  .or(z.literal("").transform(() => null));

export const CreateIssueSchema = z.object({
  title: z.string().trim().min(3, "Give the issue a title.").max(200),
  description: z.string().trim().min(1, "Describe the issue."),
  source: z.enum(ISSUE_SOURCES),
  sourceReference: z.string().trim().max(200).nullish(),
  issueType: z.enum(ISSUE_TYPES),
  severity: z.enum(ISSUE_SEVERITIES),
  rootCause: z.string().trim().nullish(),
  riskTheme: z.string().trim().max(50).nullish(),
  ownerId: OptionalUuid,
  dueDate: DateOnly.nullish().or(z.literal("").transform(() => null)),
});
export type CreateIssueInput = z.input<typeof CreateIssueSchema>;

export const PromoteObservationSchema = z.object({
  observationId: z.string().uuid(),
});
export type PromoteObservationInput = z.input<typeof PromoteObservationSchema>;

export const AssignIssueOwnerSchema = z.object({
  issueId: z.string().uuid(),
  ownerId: z.string().uuid(),
});
export type AssignIssueOwnerInput = z.input<typeof AssignIssueOwnerSchema>;

export const RequestClosureSchema = z.object({
  issueId: z.string().uuid(),
  remarks: z.string().trim().min(1, "Say what was verified.").max(2000),
});
export type RequestClosureInput = z.input<typeof RequestClosureSchema>;

export const DecideClosureSchema = z.object({
  issueId: z.string().uuid(),
  remarks: z.string().trim().max(2000).nullish(),
});
export type DecideClosureInput = z.input<typeof DecideClosureSchema>;

export const AcceptRiskSchema = z.object({
  issueId: z.string().uuid(),
  justification: z
    .string()
    .trim()
    .min(
      MIN_RISK_JUSTIFICATION,
      `State why the risk is accepted (at least ${MIN_RISK_JUSTIFICATION} characters).`,
    )
    .max(4000),
});
export type AcceptRiskInput = z.input<typeof AcceptRiskSchema>;

export const CreateActionPlanSchema = z.object({
  issueId: z.string().uuid(),
  title: z.string().trim().min(3, "Give the action a title.").max(200),
  description: z.string().trim().min(1, "Describe the corrective action."),
  priority: z.enum(ACTION_PLAN_PRIORITIES),
  ownerId: z.string().uuid("Choose an owner."),
  dueDate: DateOnly,
});
export type CreateActionPlanInput = z.input<typeof CreateActionPlanSchema>;

export const AssignPlanOwnerSchema = z.object({
  actionPlanId: z.string().uuid(),
  ownerId: z.string().uuid(),
});
export type AssignPlanOwnerInput = z.input<typeof AssignPlanOwnerSchema>;

export const RevisePlanDueDateSchema = z.object({
  actionPlanId: z.string().uuid(),
  revisedDueDate: DateOnly,
  reason: z.string().trim().min(5, "Give a reason for the revision.").max(500),
});
export type RevisePlanDueDateInput = z.input<typeof RevisePlanDueDateSchema>;

export const PlanIdSchema = z.object({ actionPlanId: z.string().uuid() });
export type PlanIdInput = z.input<typeof PlanIdSchema>;

export const AddMilestoneSchema = z.object({
  actionPlanId: z.string().uuid(),
  title: z.string().trim().min(2, "Name the milestone.").max(200),
  targetDate: DateOnly,
  weightPct: z.coerce.number().int().min(1).max(100),
});
export type AddMilestoneInput = z.input<typeof AddMilestoneSchema>;

export const SetMilestoneStatusSchema = z.object({
  milestoneId: z.string().uuid(),
  status: z.enum(MILESTONE_STATUSES),
});
export type SetMilestoneStatusInput = z.input<typeof SetMilestoneStatusSchema>;
