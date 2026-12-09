/**
 * Action Taken Report (ATR) workflow for regulatory observations (SDD M19).
 *
 *   DRAFT ──submit_for_review──▶ UNDER_REVIEW ──approve (CAE)──▶ CAE_APPROVED
 *     ▲                              │                                │
 *     └────────return_to_draft───────┘                 submit_to_authority
 *                                                                     ▼
 *   REOPENED ◀──────────reopen (RBI comments)────────────────── SUBMITTED
 *     │                                                               │
 *     └──submit_for_review──▶ UNDER_REVIEW …                       accept
 *                                                                     ▼
 *                                                                 ACCEPTED
 *
 * Maker-checker: whoever sent the ATR for review may not approve or return
 * it. Pure: takes values, returns values; no Prisma, no clock.
 */

import type { Permission } from "./permissions";
import { requireDistinctActor } from "./maker-checker";

export const ATR_STATUSES = [
  "DRAFT",
  "UNDER_REVIEW",
  "CAE_APPROVED",
  "SUBMITTED",
  "ACCEPTED",
  "REOPENED",
] as const;

export type AtrStatus = (typeof ATR_STATUSES)[number];

export const ATR_ACTIONS = [
  "submit_for_review",
  "return_to_draft",
  "approve",
  "submit_to_authority",
  "reopen",
  "accept",
] as const;

export type AtrAction = (typeof ATR_ACTIONS)[number];

interface TransitionRule {
  from: readonly AtrStatus[];
  to: AtrStatus;
  permission: Permission;
  /** The actor must differ from atrPreparedById (maker-checker). */
  checker: boolean;
  needsComment: boolean;
  needsSubmission: boolean;
  needsAtrText: boolean;
}

export const ATR_TRANSITIONS: Record<AtrAction, TransitionRule> = {
  submit_for_review: {
    from: ["DRAFT", "REOPENED"],
    to: "UNDER_REVIEW",
    permission: "regulatory:manage",
    checker: false,
    needsComment: false,
    needsSubmission: false,
    needsAtrText: true,
  },
  return_to_draft: {
    from: ["UNDER_REVIEW"],
    to: "DRAFT",
    permission: "regulatory:atr_approve",
    checker: true,
    needsComment: true,
    needsSubmission: false,
    needsAtrText: false,
  },
  approve: {
    from: ["UNDER_REVIEW"],
    to: "CAE_APPROVED",
    permission: "regulatory:atr_approve",
    checker: true,
    needsComment: false,
    needsSubmission: false,
    needsAtrText: true,
  },
  submit_to_authority: {
    from: ["CAE_APPROVED"],
    to: "SUBMITTED",
    permission: "regulatory:atr_submit",
    checker: false,
    needsComment: false,
    needsSubmission: true,
    needsAtrText: true,
  },
  reopen: {
    from: ["SUBMITTED"],
    to: "REOPENED",
    permission: "regulatory:manage",
    checker: false,
    needsComment: true,
    needsSubmission: false,
    needsAtrText: false,
  },
  accept: {
    from: ["SUBMITTED"],
    to: "ACCEPTED",
    permission: "regulatory:manage",
    checker: false,
    needsComment: false,
    needsSubmission: false,
    needsAtrText: false,
  },
};

const STATUS_LABELS: Record<AtrStatus, string> = {
  DRAFT: "Draft",
  UNDER_REVIEW: "Under review",
  CAE_APPROVED: "Approved by CAE",
  SUBMITTED: "Submitted",
  ACCEPTED: "Accepted",
  REOPENED: "Reopened",
};

const ACTION_LABELS: Record<AtrAction, string> = {
  submit_for_review: "Send for CAE review",
  return_to_draft: "Return to draft",
  approve: "Approve ATR",
  submit_to_authority: "Record submission",
  reopen: "Reopen on comments",
  accept: "Record acceptance",
};

export function isAtrStatus(value: string): value is AtrStatus {
  return (ATR_STATUSES as readonly string[]).includes(value);
}

export function isAtrAction(value: string): value is AtrAction {
  return (ATR_ACTIONS as readonly string[]).includes(value);
}

export function atrStatusLabel(status: string): string {
  return isAtrStatus(status) ? STATUS_LABELS[status] : status;
}

export function atrActionLabel(action: AtrAction): string {
  return ACTION_LABELS[action];
}

/** ATR text may be edited only while the bank holds the pen. */
export function isAtrEditable(status: string): boolean {
  return status === "DRAFT" || status === "REOPENED";
}

/** The observation is closed for follow-up once the authority accepts. */
export function isAtrClosed(status: string): boolean {
  return status === "ACCEPTED";
}

/** The bank still owes a response: no ATR has gone out on the current round. */
export function isAtrPending(status: string): boolean {
  return (
    status === "DRAFT" ||
    status === "UNDER_REVIEW" ||
    status === "CAE_APPROVED" ||
    status === "REOPENED"
  );
}

export interface AtrRecord {
  atrStatus: string;
  atrText: string | null;
  atrPreparedById: string | null;
}

export interface AtrTransitionInput {
  comment?: string | null;
  submissionDate?: Date | null;
  submissionReference?: string | null;
}

export type AtrTransitionResult =
  { allowed: true; to: AtrStatus } | { allowed: false; reason: string };

/**
 * Decide whether `actorId`, holding `permissions`, may take `action` on the
 * record. Pass the server-side record, never client-sent state.
 */
export function evaluateAtrTransition(args: {
  record: AtrRecord;
  action: AtrAction;
  actorId: string;
  permissions: readonly Permission[];
  input?: AtrTransitionInput;
}): AtrTransitionResult {
  const { record, action, actorId, permissions, input = {} } = args;
  const rule = ATR_TRANSITIONS[action];

  if (!isAtrStatus(record.atrStatus)) {
    return {
      allowed: false,
      reason: `Unknown ATR status "${record.atrStatus}".`,
    };
  }
  const from = record.atrStatus;

  if (!rule.from.includes(from)) {
    return {
      allowed: false,
      reason: `"${ACTION_LABELS[action]}" is not possible while the ATR is ${STATUS_LABELS[from].toLowerCase()}.`,
    };
  }

  if (!permissions.includes(rule.permission)) {
    return {
      allowed: false,
      reason: "You do not have permission for this ATR step.",
    };
  }

  if (rule.needsAtrText && !record.atrText?.trim()) {
    return {
      allowed: false,
      reason: "Write the action taken before moving the ATR on.",
    };
  }

  if (rule.needsComment && !input.comment?.trim()) {
    return {
      allowed: false,
      reason:
        action === "reopen"
          ? "Record the comments received that reopen this para."
          : "Say why the ATR is going back to draft.",
    };
  }

  if (rule.needsSubmission) {
    if (!input.submissionDate || isNaN(input.submissionDate.getTime())) {
      return { allowed: false, reason: "Enter the submission date." };
    }
    if (!input.submissionReference?.trim()) {
      return {
        allowed: false,
        reason: "Enter the submission reference (forwarding letter number).",
      };
    }
  }

  if (rule.checker) {
    const check = requireDistinctActor(actorId, [
      { verb: "prepared", userId: record.atrPreparedById },
    ]);
    if (!check.allowed) return { allowed: false, reason: check.reason };
  }

  return { allowed: true, to: rule.to };
}

/**
 * Actions the actor could take now, ignoring input still to be typed
 * (comment, submission details). For showing buttons only; the server
 * re-evaluates with evaluateAtrTransition.
 */
export function availableAtrActions(args: {
  record: AtrRecord;
  actorId: string;
  permissions: readonly Permission[];
}): AtrAction[] {
  return ATR_ACTIONS.filter((action) => {
    const result = evaluateAtrTransition({
      ...args,
      action,
      input: {
        comment: "x",
        submissionDate: new Date(0),
        submissionReference: "x",
      },
    });
    return result.allowed;
  });
}
