/**
 * Annual Audit Plan State Machine — Pure TypeScript
 *
 * One version of a fiscal year's audit plan (SDD M1):
 *
 *   DRAFT ──Submit──▶ SUBMITTED ──Approve──▶ APPROVED ──Record ACB approval──▶ BOARD_APPROVED
 *     ▲                   │                     │                                   │
 *     └──────Return───────┘                     └──────────Revise──▶ SUPERSEDED ◀───┘
 *
 * - Submit (AUDIT_MANAGER, CAE): the plan carries at least one engagement.
 * - Return (CAE): a reason is required; the version goes back to DRAFT.
 * - Approve (CAE): maker-checker, the approver is not the submitter.
 * - Record ACB approval (CAE): the board resolution reference and date lock
 *   the version.
 * - Revise (AUDIT_MANAGER, CAE): an approved version is superseded by version
 *   n+1 in DRAFT. The server action creates the new row; this machine only
 *   says whether the old one may move to SUPERSEDED.
 *
 * Spec: docs/superpowers/specs/2026-12-09-core-cycle-gaps-design.md §1.
 *
 * Two kinds of guard, kept apart so the UI can offer an action before the
 * user has typed its inputs:
 * - `prerequisite` reads facts about the plan and the actor (engagement count,
 *   who submitted). A failing prerequisite means the action is not offered.
 * - `inputGuard` reads what the user supplies with the action (reason,
 *   resolution ref and date). It is checked only when the action is taken.
 *
 * Zero dependencies beyond Prisma-generated types. No clock, no database.
 */

import type { AnnualPlanStatus, Role } from "@/generated/prisma/enums";

export type { AnnualPlanStatus };

// ─── Types ──────────────────────────────────────────────────────────────────

export type AnnualPlanTransitionResult =
  { allowed: true } | { allowed: false; reason: string };

export type AnnualPlanAction =
  "SUBMIT" | "RETURN" | "APPROVE" | "RECORD_BOARD_APPROVAL" | "REVISE";

/** Facts about the plan version and the person acting on it. */
export type AnnualPlanContext = {
  /** The user attempting the action. */
  actorId: string;
  /** Who submitted the version now under review; null before submit. */
  submittedById: string | null;
  /** Engagements the plan carries (surprise and cancelled excluded). */
  engagementCount: number;
};

/** What the user supplies with the action. */
export type AnnualPlanInput = {
  returnReason?: string | null;
  boardResolutionRef?: string | null;
  boardApprovedAt?: Date | null;
};

export type AnnualPlanTransitionDef = {
  action: AnnualPlanAction;
  to: AnnualPlanStatus;
  label: string;
  allowedRoles: Role[];
  prerequisite?: (ctx: AnnualPlanContext) => AnnualPlanTransitionResult;
  inputGuard?: (input: AnnualPlanInput) => AnnualPlanTransitionResult;
};

export type AvailableAnnualPlanAction = Pick<
  AnnualPlanTransitionDef,
  "action" | "to" | "label"
>;

// ─── Guards ─────────────────────────────────────────────────────────────────

const ALLOWED: AnnualPlanTransitionResult = { allowed: true };

function hasText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

const reviseDef: AnnualPlanTransitionDef = {
  action: "REVISE",
  to: "SUPERSEDED",
  label: "Revise plan",
  allowedRoles: ["AUDIT_MANAGER", "CAE"],
};

// ─── Transition Map ─────────────────────────────────────────────────────────

/**
 * Exhaustive map of the annual plan lifecycle. Adding an AnnualPlanStatus
 * value without an entry here is a compile error.
 */
export const ANNUAL_PLAN_TRANSITIONS: Record<
  AnnualPlanStatus,
  AnnualPlanTransitionDef[]
> = {
  DRAFT: [
    {
      action: "SUBMIT",
      to: "SUBMITTED",
      label: "Submit for approval",
      allowedRoles: ["AUDIT_MANAGER", "CAE"],
      prerequisite: (ctx) =>
        ctx.engagementCount > 0
          ? ALLOWED
          : {
              allowed: false,
              reason: "The plan has no engagements to submit.",
            },
    },
  ],

  SUBMITTED: [
    {
      action: "APPROVE",
      to: "APPROVED",
      label: "Approve",
      allowedRoles: ["CAE"],
      prerequisite: (ctx) =>
        ctx.submittedById !== null && ctx.submittedById === ctx.actorId
          ? {
              allowed: false,
              reason:
                "You submitted this version. Another CAE must approve it.",
            }
          : ALLOWED,
    },
    {
      action: "RETURN",
      to: "DRAFT",
      label: "Return with reason",
      allowedRoles: ["CAE"],
      inputGuard: (input) =>
        hasText(input.returnReason)
          ? ALLOWED
          : { allowed: false, reason: "Give a reason for returning the plan." },
    },
  ],

  APPROVED: [
    {
      action: "RECORD_BOARD_APPROVAL",
      to: "BOARD_APPROVED",
      label: "Record ACB approval",
      allowedRoles: ["CAE"],
      inputGuard: (input) => {
        if (!hasText(input.boardResolutionRef)) {
          return {
            allowed: false,
            reason: "Enter the ACB resolution reference.",
          };
        }
        if (
          !(input.boardApprovedAt instanceof Date) ||
          Number.isNaN(input.boardApprovedAt.getTime())
        ) {
          return {
            allowed: false,
            reason: "Enter the date of the ACB resolution.",
          };
        }
        return ALLOWED;
      },
    },
    reviseDef,
  ],

  BOARD_APPROVED: [reviseDef],

  // Terminal: a superseded version stays readable through its snapshot.
  SUPERSEDED: [],
};

// ─── Core Functions ─────────────────────────────────────────────────────────

/**
 * Whether `action` may be taken on a version in status `from`.
 *
 * Order of checks, so the reason names the binding constraint: the action
 * exists for this status, the user holds a role for it, the prerequisite,
 * then the user's input.
 */
export function canTransitionAnnualPlan(
  from: AnnualPlanStatus,
  action: AnnualPlanAction,
  userRoles: Role[],
  ctx: AnnualPlanContext,
  input: AnnualPlanInput = {},
): AnnualPlanTransitionResult {
  const transition = ANNUAL_PLAN_TRANSITIONS[from].find(
    (t) => t.action === action,
  );
  if (!transition) {
    return {
      allowed: false,
      reason: `This plan is ${statusPhrase(from)} and cannot be ${actionPast(action)}.`,
    };
  }

  if (!transition.allowedRoles.some((role) => userRoles.includes(role))) {
    return {
      allowed: false,
      reason: `User lacks required role: ${transition.allowedRoles.join(" or ")}`,
    };
  }

  if (transition.prerequisite) {
    const result = transition.prerequisite(ctx);
    if (!result.allowed) return result;
  }

  if (transition.inputGuard) {
    const result = transition.inputGuard(input);
    if (!result.allowed) return result;
  }

  return ALLOWED;
}

/**
 * Actions the user may start on this version: role and prerequisite pass.
 * Input guards are not evaluated — the user has not typed the inputs yet.
 */
export function getAvailableAnnualPlanActions(
  from: AnnualPlanStatus,
  userRoles: Role[],
  ctx: AnnualPlanContext,
): AvailableAnnualPlanAction[] {
  return ANNUAL_PLAN_TRANSITIONS[from]
    .filter((t) => t.allowedRoles.some((role) => userRoles.includes(role)))
    .filter((t) => !t.prerequisite || t.prerequisite(ctx).allowed)
    .map(({ action, to, label }) => ({ action, to, label }));
}

/**
 * Actions the user holds a role for but whose prerequisite fails, with the
 * reason — so the page can say why, instead of silently hiding the action.
 */
export function getBlockedAnnualPlanActions(
  from: AnnualPlanStatus,
  userRoles: Role[],
  ctx: AnnualPlanContext,
): (AvailableAnnualPlanAction & { reason: string })[] {
  const blocked: (AvailableAnnualPlanAction & { reason: string })[] = [];
  for (const t of ANNUAL_PLAN_TRANSITIONS[from]) {
    if (!t.allowedRoles.some((role) => userRoles.includes(role))) continue;
    if (!t.prerequisite) continue;
    const result = t.prerequisite(ctx);
    if (!result.allowed) {
      blocked.push({
        action: t.action,
        to: t.to,
        label: t.label,
        reason: result.reason,
      });
    }
  }
  return blocked;
}

/** "Approved" for the engagement gate: APPROVED or BOARD_APPROVED. */
export function isAnnualPlanApproved(status: AnnualPlanStatus): boolean {
  return status === "APPROVED" || status === "BOARD_APPROVED";
}

/** State word shown on the status strip. */
export function statusWord(status: AnnualPlanStatus): string {
  const words: Record<AnnualPlanStatus, string> = {
    DRAFT: "Draft",
    SUBMITTED: "Submitted",
    APPROVED: "Approved",
    BOARD_APPROVED: "ACB approved",
    SUPERSEDED: "Superseded",
  };
  return words[status];
}

function statusPhrase(status: AnnualPlanStatus): string {
  const phrases: Record<AnnualPlanStatus, string> = {
    DRAFT: "a draft",
    SUBMITTED: "submitted",
    APPROVED: "approved",
    BOARD_APPROVED: "ACB approved",
    SUPERSEDED: "superseded",
  };
  return phrases[status];
}

function actionPast(action: AnnualPlanAction): string {
  const words: Record<AnnualPlanAction, string> = {
    SUBMIT: "submitted",
    RETURN: "returned",
    APPROVE: "approved",
    RECORD_BOARD_APPROVAL: "recorded as ACB approved",
    REVISE: "revised",
  };
  return words[action];
}
