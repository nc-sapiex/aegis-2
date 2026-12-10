/**
 * Pre-audit data requisition rules (SDD M2).
 *
 * Pure: values in, values out. No Prisma, no clock. The actions call these
 * before they write, so a rule lives in exactly one place and the tests beside
 * this file pin it.
 *
 * Spec: docs/superpowers/specs/2026-12-09-core-cycle-gaps-design.md §2.
 */
import { hasPermission, type Role } from "@/lib/permissions";

export type RequisitionStatus = "DRAFT" | "SENT" | "CLOSED";

export type RequisitionItemStatus =
  "REQUESTED" | "SUBMITTED" | "NOT_AVAILABLE" | "ACCEPTED" | "RETURNED";

/** Which side of the requisition is acting on an item. */
export type RequisitionSide = "branch" | "auditor";

export type RuleResult = { ok: true } | { ok: false; error: string };

const OK: RuleResult = { ok: true };
const refuse = (error: string): RuleResult => ({ ok: false, error });

/** Engagement statuses in which a requisition may be started or sent. */
export const REQUISITION_ENGAGEMENT_STATUSES: readonly string[] = [
  "PLANNED",
  "TEAM_ASSIGNED",
];

export const REMARK_MAX_LENGTH = 2000;

// ─── Item transitions ──────────────────────────────────────────────────────

/**
 * Allowed item moves, by side.
 *
 * Branch: an open item (REQUESTED, or RETURNED by the auditor) becomes
 * SUBMITTED or NOT_AVAILABLE. Auditor: a SUBMITTED item becomes ACCEPTED or
 * RETURNED. NOT_AVAILABLE is final for the auditor; it counts as received.
 */
export const ITEM_TRANSITIONS: Record<
  RequisitionSide,
  Partial<Record<RequisitionItemStatus, readonly RequisitionItemStatus[]>>
> = {
  branch: {
    REQUESTED: ["SUBMITTED", "NOT_AVAILABLE"],
    RETURNED: ["SUBMITTED", "NOT_AVAILABLE"],
  },
  auditor: {
    SUBMITTED: ["ACCEPTED", "RETURNED"],
  },
};

/** Moves that may not be made without a remark. */
const REMARK_REQUIRED: Record<
  RequisitionSide,
  readonly RequisitionItemStatus[]
> = {
  branch: ["NOT_AVAILABLE"],
  auditor: ["RETURNED"],
};

export function checkItemTransition(input: {
  side: RequisitionSide;
  requisitionStatus: RequisitionStatus;
  from: RequisitionItemStatus;
  to: RequisitionItemStatus;
  remark?: string | null;
}): RuleResult {
  if (input.requisitionStatus !== "SENT") {
    return refuse(
      input.requisitionStatus === "DRAFT"
        ? "This requisition has not been sent to the branch yet."
        : "This requisition is closed.",
    );
  }

  const allowed = ITEM_TRANSITIONS[input.side][input.from] ?? [];
  if (!allowed.includes(input.to)) {
    return refuse(
      `An item that is ${statusWord(input.from).toLowerCase()} cannot be marked ${statusWord(input.to).toLowerCase()}.`,
    );
  }

  const remark = input.remark?.trim() ?? "";
  if (REMARK_REQUIRED[input.side].includes(input.to) && remark.length === 0) {
    return refuse(
      input.to === "NOT_AVAILABLE"
        ? "Say why the item is not available."
        : "Say what the branch must correct before returning the item.",
    );
  }
  if (remark.length > REMARK_MAX_LENGTH) {
    return refuse(`Remarks are limited to ${REMARK_MAX_LENGTH} characters.`);
  }

  return OK;
}

/** Items the branch may still answer (and attach files to). */
export function isItemOpenForBranch(status: RequisitionItemStatus): boolean {
  return status === "REQUESTED" || status === "RETURNED";
}

/** Whether the branch may attach a file to this item right now. */
export function canUploadToItem(input: {
  requisitionStatus: RequisitionStatus;
  itemStatus: RequisitionItemStatus;
}): RuleResult {
  if (input.requisitionStatus !== "SENT") {
    return refuse("Files can be attached only while the requisition is open.");
  }
  if (!isItemOpenForBranch(input.itemStatus)) {
    return refuse(
      "Files can be attached only to items that are requested or returned.",
    );
  }
  return OK;
}

// ─── Requisition lifecycle ─────────────────────────────────────────────────

/** Whether a requisition may be started for this engagement. */
export function canStartRequisition(input: {
  engagementStatus: string;
  branchId: string | null;
}): RuleResult {
  if (!input.branchId) {
    return refuse(
      "This engagement is not linked to a branch, so there is no branch to send a requisition to.",
    );
  }
  if (!REQUISITION_ENGAGEMENT_STATUSES.includes(input.engagementStatus)) {
    return refuse(
      "A requisition can be started only before fieldwork, while the engagement is Planned or Team Assigned.",
    );
  }
  return OK;
}

export function canSendRequisition(input: {
  status: RequisitionStatus;
  itemCount: number;
  engagementStatus: string;
  branchId: string | null;
}): RuleResult {
  if (input.status !== "DRAFT") {
    return refuse("This requisition has already been sent.");
  }
  if (input.itemCount < 1) {
    return refuse("Add at least one item before sending.");
  }
  if (!input.branchId) {
    return refuse(
      "This engagement is not linked to a branch, so there is no branch to send a requisition to.",
    );
  }
  if (!REQUISITION_ENGAGEMENT_STATUSES.includes(input.engagementStatus)) {
    return refuse(
      "A requisition can be sent only while the engagement is Planned or Team Assigned.",
    );
  }
  return OK;
}

export type ItemListChange = "add" | "edit" | "remove";

/**
 * Item list edits. A draft is freely editable. Once sent, the list only
 * grows: the branch has seen every existing item, so none may be edited or
 * removed. A closed requisition is read-only.
 */
export function canChangeItems(input: {
  status: RequisitionStatus;
  change: ItemListChange;
}): RuleResult {
  if (input.status === "DRAFT") return OK;
  if (input.status === "SENT") {
    return input.change === "add"
      ? OK
      : refuse(
          "Items already sent to the branch cannot be edited or removed. Add a new item instead.",
        );
  }
  return refuse("This requisition is closed.");
}

/** Statuses that settle an item for closing purposes. */
const SETTLED: readonly RequisitionItemStatus[] = ["ACCEPTED", "NOT_AVAILABLE"];

export function canCloseRequisition(input: {
  status: RequisitionStatus;
  items: readonly { status: RequisitionItemStatus }[];
}): RuleResult {
  if (input.status !== "SENT") {
    return refuse(
      input.status === "DRAFT"
        ? "A draft requisition cannot be closed. Send it first."
        : "This requisition is already closed.",
    );
  }
  const open = input.items.filter((item) => !SETTLED.includes(item.status));
  if (open.length > 0) {
    return refuse(
      `${open.length} item${open.length === 1 ? " is" : "s are"} not yet accepted or marked not available.`,
    );
  }
  return OK;
}

// ─── Progress ──────────────────────────────────────────────────────────────

export type RequisitionProgress = {
  total: number;
  /** SUBMITTED + ACCEPTED + NOT_AVAILABLE: the branch has answered. */
  received: number;
  requested: number;
  submitted: number;
  accepted: number;
  notAvailable: number;
  returned: number;
};

export function requisitionProgress(
  items: readonly { status: RequisitionItemStatus }[],
): RequisitionProgress {
  const progress: RequisitionProgress = {
    total: items.length,
    received: 0,
    requested: 0,
    submitted: 0,
    accepted: 0,
    notAvailable: 0,
    returned: 0,
  };
  for (const { status } of items) {
    switch (status) {
      case "REQUESTED":
        progress.requested++;
        break;
      case "SUBMITTED":
        progress.submitted++;
        progress.received++;
        break;
      case "ACCEPTED":
        progress.accepted++;
        progress.received++;
        break;
      case "NOT_AVAILABLE":
        progress.notAvailable++;
        progress.received++;
        break;
      case "RETURNED":
        progress.returned++;
        break;
    }
  }
  return progress;
}

/** "Requisition: 9 of 15 received" */
export function progressLabel(progress: {
  received: number;
  total: number;
}): string {
  return `Requisition: ${progress.received} of ${progress.total} received`;
}

// ─── Words shown in the UI ─────────────────────────────────────────────────

export function statusWord(status: RequisitionItemStatus): string {
  switch (status) {
    case "REQUESTED":
      return "Requested";
    case "SUBMITTED":
      return "Submitted";
    case "NOT_AVAILABLE":
      return "Not available";
    case "ACCEPTED":
      return "Accepted";
    case "RETURNED":
      return "Returned";
  }
}

export function requisitionStatusWord(status: RequisitionStatus): string {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "SENT":
      return "Sent";
    case "CLOSED":
      return "Closed";
  }
}

// ─── Who sees what ─────────────────────────────────────────────────────────

/**
 * True when every requisition:read the user holds comes from BRANCH_HEAD, so
 * reads must be limited to their assigned branches (and to sent
 * requisitions). A user who also holds a team role keeps the tenant-wide view.
 */
export function isBranchScopedRequisitionReader(roles: Role[]): boolean {
  const tenantWide = roles.some(
    (role) =>
      role !== "BRANCH_HEAD" && hasPermission([role], "requisition:read"),
  );
  if (tenantWide) return false;
  return roles.includes("BRANCH_HEAD");
}

// ─── Template ──────────────────────────────────────────────────────────────

export type RequisitionTemplateItem = { title: string; description: string };

export const TEMPLATE_MAX_ITEMS = 100;
export const ITEM_TITLE_MAX_LENGTH = 200;
export const ITEM_DESCRIPTION_MAX_LENGTH = 1000;

/**
 * Read `tenant.settings.requisitionTemplate`, falling back when it is absent
 * or malformed. A stored empty list is honoured: the bank chose no defaults.
 */
export function resolveRequisitionTemplate(
  settings: unknown,
  fallback: readonly RequisitionTemplateItem[],
): RequisitionTemplateItem[] {
  const stored =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>).requisitionTemplate
      : undefined;
  if (!Array.isArray(stored)) return fallback.map((item) => ({ ...item }));

  const items: RequisitionTemplateItem[] = [];
  for (const entry of stored) {
    if (!entry || typeof entry !== "object") continue;
    const { title, description } = entry as Record<string, unknown>;
    if (typeof title !== "string" || title.trim().length === 0) continue;
    items.push({
      title: title.trim(),
      description: typeof description === "string" ? description.trim() : "",
    });
  }
  return items;
}
