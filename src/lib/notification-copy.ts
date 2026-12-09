/**
 * Title, body and link for an in-app (bell) notification.
 *
 * Pure: takes the notification type and the payload the email queue row
 * already carries, returns the copy. No Prisma, no clock. It runs inside the
 * caller's queue transaction, so it never throws: every payload value is
 * treated as unknown and a missing key degrades the copy, never the write.
 *
 * Returns null for types that are email-only (digests, invitations): those
 * produce no bell row.
 *
 * Spec: docs/superpowers/specs/2026-12-09-core-cycle-gaps-design.md §3.
 */
import { formatDate } from "@/lib/utils";

export type NotificationCopy = {
  title: string;
  body?: string;
  /** App-relative path, always starting with "/". */
  href?: string;
};

export type NotificationPayload = Record<string, unknown> | null | undefined;

/**
 * Which side of an observation the recipient is on. One overdue escalation
 * goes to the assignee (auditee screens) and to auditors and managers
 * (findings screens) with the same payload.
 */
export type NotificationAudience = "auditee" | "auditor";

export type NotificationCopyOptions = {
  audience?: NotificationAudience;
};

/** Types that are summaries or pre-sign-in mail: no bell row. */
const EMAIL_ONLY_TYPES = new Set([
  "WEEKLY_DIGEST",
  "BULK_DIGEST",
  "INVITATION",
]);

const MAX_TITLE = 160;
const MAX_BODY = 400;

function str(payload: NotificationPayload, key: string): string | undefined {
  const value = payload?.[key];
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function num(payload: NotificationPayload, key: string): number | undefined {
  const value = payload?.[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** Path segment from a payload id; anything that is not a plain id is dropped. */
function id(payload: NotificationPayload, key: string): string | undefined {
  const value = str(payload, key);
  return value && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : undefined;
}

function dueDate(payload: NotificationPayload, key = "dueDate") {
  const value = str(payload, key);
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : formatDate(parsed);
}

function days(n: number) {
  return `${n} day${n === 1 ? "" : "s"}`;
}

/** "Title", "Title at Branch", or a fallback when the title is missing. */
function subject(payload: NotificationPayload, fallback: string) {
  const title = str(payload, "observationTitle");
  const branch = str(payload, "branchName");
  if (title && branch) return `${title}, ${branch}`;
  return title ?? (branch ? `${fallback}, ${branch}` : fallback);
}

function join(...parts: (string | undefined)[]) {
  const text = parts.filter(Boolean).join(" · ");
  return text.length > 0 ? text : undefined;
}

function observationHref(
  payload: NotificationPayload,
  audience: NotificationAudience,
): string | undefined {
  const observationId = id(payload, "observationId");
  if (!observationId) return undefined;
  return audience === "auditee"
    ? `/auditee/${observationId}`
    : `/findings/${observationId}`;
}

/**
 * Compliance escalation (run-escalation-job.ts) reuses DEADLINE_REMINDER_7D
 * and OVERDUE_ESCALATION with a compliance-item payload. Its payload.subject
 * is built before the item is known, so the copy is rebuilt from the item
 * fields instead.
 */
function complianceEscalationCopy(
  payload: NotificationPayload,
): NotificationCopy {
  const level = num(payload, "escalationLevel");
  const overdue = num(payload, "daysOverdue");
  return {
    title: `Compliance overdue: ${subject(payload, "compliance item")}`,
    body: join(
      overdue !== undefined ? `${days(overdue)} overdue` : undefined,
      level !== undefined ? `Escalation level ${level}` : undefined,
    ),
    href: "/compliance",
  };
}

type CopyBuilder = (
  payload: NotificationPayload,
  options: NotificationCopyOptions,
) => NotificationCopy;

function deadlineReminder(daysLeft: number): CopyBuilder {
  return (payload, options) => {
    if (payload?.complianceItemId !== undefined) {
      return complianceEscalationCopy(payload);
    }
    const due = dueDate(payload);
    return {
      title: `Response due in ${days(daysLeft)}: ${subject(payload, "observation")}`,
      body: join(due ? `Due ${due}` : undefined, str(payload, "severity")),
      href: observationHref(payload, options.audience ?? "auditee"),
    };
  };
}

const ANNUAL_PLAN_EVENTS: Record<string, string> = {
  "annual_plan.submitted": "Annual audit plan submitted for approval",
  "annual_plan.returned": "Annual audit plan returned for changes",
  "annual_plan.approved": "Annual audit plan approved",
  "annual_plan.board_approved": "Board approval recorded for annual audit plan",
};

function annualPlanCopy(title: string): CopyBuilder {
  return (payload) => {
    const year = str(payload, "fiscalYear");
    const version = num(payload, "version");
    return {
      title: year ? `${title}, ${year}` : title,
      body: join(
        version !== undefined ? `Version ${version}` : undefined,
        str(payload, "remarks"),
      ),
      href: "/audit-plans",
    };
  };
}

const BUILDERS: Record<string, CopyBuilder> = {
  OBSERVATION_ASSIGNED: (payload, options) => {
    const due = dueDate(payload);
    return {
      title: `Observation assigned: ${subject(payload, "observation")}`,
      body: join(str(payload, "severity"), due ? `Due ${due}` : undefined),
      href: observationHref(payload, options.audience ?? "auditee"),
    };
  },

  RESPONSE_SUBMITTED: (payload, options) => ({
    title: `Response submitted: ${subject(payload, "observation")}`,
    body: join(str(payload, "severity"), str(payload, "responseType")),
    href: observationHref(payload, options.audience ?? "auditor"),
  }),

  DEADLINE_REMINDER_7D: deadlineReminder(7),
  DEADLINE_REMINDER_3D: deadlineReminder(3),
  DEADLINE_REMINDER_1D: deadlineReminder(1),

  OVERDUE_ESCALATION: (payload, options) => {
    if (payload?.complianceItemId !== undefined) {
      return complianceEscalationCopy(payload);
    }
    const overdue = num(payload, "overdueDays");
    return {
      title: `Overdue: ${subject(payload, "observation")}`,
      body: join(
        overdue !== undefined ? `${days(overdue)} past due` : undefined,
        str(payload, "severity"),
      ),
      href: observationHref(payload, options.audience ?? "auditor"),
    };
  },

  REQUISITION_SENT: (payload) => {
    const requisitionId = id(payload, "requisitionId");
    const branch = str(payload, "branchName");
    const due = dueDate(payload);
    return {
      title: branch
        ? `Data requisition received for ${branch}`
        : "Data requisition received",
      body: due ? `Due ${due}` : undefined,
      href: requisitionId
        ? `/auditee/requisitions/${requisitionId}`
        : "/auditee/requisitions",
    };
  },

  AUDIT_CHAIN_TAMPER_DETECTED: (payload) => {
    const sequence = str(payload, "firstBadSequence");
    return {
      title: "Audit log integrity check failed",
      body: sequence ? `First broken entry: #${sequence}` : undefined,
      href: "/admin/audit-chain",
    };
  },

  // Written by rbia-overdue-escalation.ts. Not a NotificationType value today
  // (the job casts it), so it is keyed by the string.
  BM_BATCH_OVERDUE: (payload) => {
    const engagementId = id(payload, "engagementId");
    const overdue = num(payload, "overdueDays");
    const branch = str(payload, "branchName");
    return {
      title: branch
        ? `Branch Manager responses overdue: ${branch}`
        : "Branch Manager responses overdue",
      body:
        overdue !== undefined ? `${days(overdue)} past deadline` : undefined,
      href: engagementId ? `/audit-execution/${engagementId}` : undefined,
    };
  },

  ...Object.fromEntries(
    Object.entries(ANNUAL_PLAN_EVENTS).map(([event, title]) => [
      event,
      annualPlanCopy(title),
    ]),
  ),
};

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function clean(copy: NotificationCopy): NotificationCopy {
  const out: NotificationCopy = { title: clip(copy.title, MAX_TITLE) };
  if (copy.body) out.body = clip(copy.body, MAX_BODY);
  if (copy.href && copy.href.startsWith("/") && !copy.href.startsWith("//")) {
    out.href = copy.href;
  }
  return out;
}

/**
 * Copy for one bell row, or null when the type has no bell row.
 * Unknown types get a neutral title so a new caller never loses the row.
 */
export function notificationCopy(
  type: string,
  payload: NotificationPayload,
  options: NotificationCopyOptions = {},
): NotificationCopy | null {
  if (EMAIL_ONLY_TYPES.has(type)) return null;
  try {
    const builder = BUILDERS[type];
    if (builder) return clean(builder(payload, options));
    const title = str(payload, "title") ?? str(payload, "subject");
    return clean({ title: title ?? "New notification" });
  } catch {
    return { title: "New notification" };
  }
}
