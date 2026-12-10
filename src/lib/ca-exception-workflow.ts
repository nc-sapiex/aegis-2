/**
 * Data-exception triage workflow (SDD M10 "status tracking").
 *
 * Pure. OPEN → UNDER_REVIEW → EXPLAINED / ESCALATED / CLOSED. ESCALATED is
 * reached only by escalating to an observation (which records the link), so
 * no plain status change targets it. Explaining, closing and reopening need a
 * note: the register is evidence of why an exception was set aside.
 */

export const DATA_EXCEPTION_STATUSES = [
  "OPEN",
  "UNDER_REVIEW",
  "EXPLAINED",
  "ESCALATED",
  "CLOSED",
] as const;

export type DataExceptionStatus = (typeof DATA_EXCEPTION_STATUSES)[number];

export const DATA_EXCEPTION_STATUS_LABEL: Record<DataExceptionStatus, string> =
  {
    OPEN: "Open",
    UNDER_REVIEW: "Under review",
    EXPLAINED: "Explained",
    ESCALATED: "Escalated to observation",
    CLOSED: "Closed",
  };

const TRANSITIONS: Record<DataExceptionStatus, DataExceptionStatus[]> = {
  OPEN: ["UNDER_REVIEW", "EXPLAINED", "CLOSED"],
  UNDER_REVIEW: ["OPEN", "EXPLAINED", "CLOSED"],
  EXPLAINED: ["UNDER_REVIEW", "CLOSED"],
  ESCALATED: ["CLOSED"],
  CLOSED: ["OPEN"],
};

const NOTE_REQUIRED_FOR = new Set<DataExceptionStatus>([
  "EXPLAINED",
  "CLOSED",
  "OPEN",
]);

export function allowedTransitions(
  from: DataExceptionStatus,
): DataExceptionStatus[] {
  return TRANSITIONS[from];
}

export function noteRequired(to: DataExceptionStatus): boolean {
  return NOTE_REQUIRED_FOR.has(to);
}

export function checkTransition(
  from: DataExceptionStatus,
  to: DataExceptionStatus,
  note: string | null | undefined,
): { ok: true } | { ok: false; error: string } {
  if (to === "ESCALATED") {
    return { ok: false, error: "Use Escalate to observation." };
  }
  if (!TRANSITIONS[from].includes(to)) {
    return {
      ok: false,
      error: `${DATA_EXCEPTION_STATUS_LABEL[from]} cannot move to ${DATA_EXCEPTION_STATUS_LABEL[to]}.`,
    };
  }
  if (noteRequired(to) && !note?.trim()) {
    return {
      ok: false,
      error: `A note is required to mark an exception ${DATA_EXCEPTION_STATUS_LABEL[to]}.`,
    };
  }
  return { ok: true };
}

export function canEscalate(from: DataExceptionStatus): boolean {
  return from === "OPEN" || from === "UNDER_REVIEW" || from === "EXPLAINED";
}

/** Split a bulk status change into rows that may move and rows that may not. */
export function planBulkTransition(
  items: { id: string; status: DataExceptionStatus }[],
  to: DataExceptionStatus,
  note: string | null | undefined,
): { apply: string[]; skipped: { id: string; reason: string }[] } {
  const apply: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const item of items) {
    if (item.status === to) {
      skipped.push({ id: item.id, reason: "Already in that status." });
      continue;
    }
    const check = checkTransition(item.status, to, note);
    if (check.ok) apply.push(item.id);
    else skipped.push({ id: item.id, reason: check.error });
  }
  return { apply, skipped };
}

/** Append a dated, attributed line to an exception's notes. */
export function appendNote(
  existing: string | null,
  line: { date: string; author: string; text: string },
): string {
  const entry = `${line.date} · ${line.author}: ${line.text.trim()}`;
  return existing ? `${existing}\n${entry}` : entry;
}

const SEVERITY_RANK = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 } as const;
export type CaSeverityLevel = keyof typeof SEVERITY_RANK;

/** The most severe of a set, for the observation an escalation drafts. */
export function highestSeverity(levels: CaSeverityLevel[]): CaSeverityLevel {
  return levels.reduce<CaSeverityLevel>(
    (top, s) => (SEVERITY_RANK[s] > SEVERITY_RANK[top] ? s : top),
    "LOW",
  );
}
