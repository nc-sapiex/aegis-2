/**
 * Issue state machine (SDD M12) — pure TypeScript, no Prisma, no clock.
 *
 *   OPEN → ACTION_PLANNED → IN_PROGRESS ⇄ PARTIALLY_CLOSED → CLOSED
 *   any non-terminal ──────────────────────────────────────→ ACCEPTED_RISK
 *
 * Progress states (OPEN … PARTIALLY_CLOSED) follow the action plans: the
 * action layer asks deriveProgressStatus() (src/lib/action-plan-engine.ts)
 * where the issue should sit and moves it there through canTransitionIssue().
 *
 * CLOSED needs maker-checker: someone with issue:manage requests closure once
 * every active action plan is complete (the maker), and a different user with
 * issue:manage — not the requester, not the issue owner — approves it (the
 * checker). ACCEPTED_RISK needs issue:accept_risk and a written justification.
 * CLOSED and ACCEPTED_RISK are terminal.
 */

import { requireDistinctActor } from "./maker-checker";

export const ISSUE_STATUSES = [
  "OPEN",
  "ACTION_PLANNED",
  "IN_PROGRESS",
  "PARTIALLY_CLOSED",
  "CLOSED",
  "ACCEPTED_RISK",
] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const ISSUE_SOURCES = [
  "INTERNAL_AUDIT",
  "CONCURRENT_AUDIT",
  "RBI_INSPECTION",
  "STATUTORY_AUDIT",
  "SELF_ASSESSMENT",
  "OTHER",
] as const;
export type IssueSource = (typeof ISSUE_SOURCES)[number];

export const ISSUE_TYPES = [
  "CONTROL_DEFICIENCY",
  "POLICY_VIOLATION",
  "REGULATORY_BREACH",
  "PROCESS_GAP",
  "SYSTEM_WEAKNESS",
] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

export const ISSUE_SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  OPEN: "Open",
  ACTION_PLANNED: "Action planned",
  IN_PROGRESS: "In progress",
  PARTIALLY_CLOSED: "Partially closed",
  CLOSED: "Closed",
  ACCEPTED_RISK: "Risk accepted",
};

export const ISSUE_SOURCE_LABELS: Record<IssueSource, string> = {
  INTERNAL_AUDIT: "Internal audit",
  CONCURRENT_AUDIT: "Concurrent audit",
  RBI_INSPECTION: "RBI inspection",
  STATUTORY_AUDIT: "Statutory audit",
  SELF_ASSESSMENT: "Self-assessment",
  OTHER: "Other",
};

export const ISSUE_TYPE_LABELS: Record<IssueType, string> = {
  CONTROL_DEFICIENCY: "Control deficiency",
  POLICY_VIOLATION: "Policy violation",
  REGULATORY_BREACH: "Regulatory breach",
  PROCESS_GAP: "Process gap",
  SYSTEM_WEAKNESS: "System weakness",
};

/** Minimum length of a risk-acceptance justification. */
export const MIN_RISK_JUSTIFICATION = 20;

const TERMINAL: ReadonlySet<IssueStatus> = new Set(["CLOSED", "ACCEPTED_RISK"]);

export function isIssueStatus(value: string): value is IssueStatus {
  return (ISSUE_STATUSES as readonly string[]).includes(value);
}

export function isTerminalIssueStatus(status: IssueStatus): boolean {
  return TERMINAL.has(status);
}

export type IssueTransitionResult =
  { allowed: true } | { allowed: false; reason: string };

/** Progress moves the plans can drive, both ways. */
const PROGRESS_EDGES: ReadonlyArray<[IssueStatus, IssueStatus]> = [
  ["OPEN", "ACTION_PLANNED"],
  ["ACTION_PLANNED", "OPEN"],
  ["ACTION_PLANNED", "IN_PROGRESS"],
  ["ACTION_PLANNED", "PARTIALLY_CLOSED"],
  ["IN_PROGRESS", "ACTION_PLANNED"],
  ["IN_PROGRESS", "PARTIALLY_CLOSED"],
  ["PARTIALLY_CLOSED", "IN_PROGRESS"],
  ["PARTIALLY_CLOSED", "ACTION_PLANNED"],
  ["IN_PROGRESS", "OPEN"],
  ["PARTIALLY_CLOSED", "OPEN"],
];

export interface IssueTransitionContext {
  actorId: string;
  canManage: boolean;
  canAcceptRisk: boolean;
  /** Issue owner (remediates; may not verify their own closure). */
  ownerId: string | null;
  /** Maker of the pending closure request, null when none is pending. */
  closureRequestedById: string | null;
  /** Every active action plan is complete (action-plan-engine readyForClosure). */
  readyForClosure: boolean;
  justification?: string | null;
}

/**
 * Whether `from → to` is allowed for this actor on this issue.
 */
export function canTransitionIssue(
  from: IssueStatus,
  to: IssueStatus,
  ctx: IssueTransitionContext,
): IssueTransitionResult {
  if (from === to) {
    return { allowed: false, reason: "The issue is already in that state." };
  }
  if (TERMINAL.has(from)) {
    return {
      allowed: false,
      reason: `A ${ISSUE_STATUS_LABELS[from].toLowerCase()} issue cannot change state.`,
    };
  }

  if (to === "ACCEPTED_RISK") {
    if (!ctx.canAcceptRisk) {
      return {
        allowed: false,
        reason: "Only a holder of issue:accept_risk can accept the risk.",
      };
    }
    const reason = (ctx.justification ?? "").trim();
    if (reason.length < MIN_RISK_JUSTIFICATION) {
      return {
        allowed: false,
        reason: `State why the risk is accepted (at least ${MIN_RISK_JUSTIFICATION} characters).`,
      };
    }
    return { allowed: true };
  }

  if (!ctx.canManage) {
    return { allowed: false, reason: "You cannot manage issues." };
  }

  if (to === "CLOSED") {
    if (from === "OPEN") {
      return {
        allowed: false,
        reason: "An issue with no action plan cannot be closed.",
      };
    }
    if (!ctx.readyForClosure) {
      return {
        allowed: false,
        reason: "Every active action plan must be complete before closure.",
      };
    }
    if (!ctx.closureRequestedById) {
      return {
        allowed: false,
        reason: "Closure must be requested before it can be approved.",
      };
    }
    return requireDistinctActor(ctx.actorId, [
      { verb: "requested closure of", userId: ctx.closureRequestedById },
      { verb: "own", userId: ctx.ownerId },
    ]);
  }

  if (PROGRESS_EDGES.some(([f, t]) => f === from && t === to)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Cannot move an issue from ${ISSUE_STATUS_LABELS[from]} to ${ISSUE_STATUS_LABELS[to]}.`,
  };
}

/**
 * Whether closure may be requested now (the maker step).
 */
export function canRequestClosure(
  status: IssueStatus,
  ctx: {
    canManage: boolean;
    readyForClosure: boolean;
    closureRequestedById: string | null;
  },
): IssueTransitionResult {
  if (!ctx.canManage) {
    return { allowed: false, reason: "You cannot manage issues." };
  }
  if (TERMINAL.has(status) || status === "OPEN") {
    return {
      allowed: false,
      reason: "Closure can be requested only while action is under way.",
    };
  }
  if (ctx.closureRequestedById) {
    return { allowed: false, reason: "Closure has already been requested." };
  }
  if (!ctx.readyForClosure) {
    return {
      allowed: false,
      reason: "Every active action plan must be complete before closure.",
    };
  }
  return { allowed: true };
}
