/**
 * Standard work-program generation and execution rules (SDD M9, page 44).
 *
 * Pure: no Prisma, no clock. The server action loads the control library and
 * the engagement's existing items, asks this module which test procedures to
 * add, and validates each execution update before writing it.
 */

export const CONTROL_TYPES = [
  "PREVENTIVE",
  "DETECTIVE",
  "CORRECTIVE",
  "DIRECTIVE",
] as const;
export type ControlType = (typeof CONTROL_TYPES)[number];

export const CONTROL_FREQUENCIES = [
  "TRANSACTION",
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "ANNUAL",
] as const;
export type ControlFrequency = (typeof CONTROL_FREQUENCIES)[number];

export const TEST_TYPES = ["DESIGN", "OPERATING"] as const;
export type TestType = (typeof TEST_TYPES)[number];

export const SAMPLE_METHODOLOGIES = [
  "RANDOM",
  "JUDGMENTAL",
  "SYSTEMATIC",
  "MONETARY_UNIT",
] as const;

export const WORK_PROGRAM_STATUSES = [
  "PENDING",
  "IN_PROGRESS",
  "COMPLETED",
  "NOT_APPLICABLE",
] as const;
export type WorkProgramStatus = (typeof WORK_PROGRAM_STATUSES)[number];

export const WORK_PROGRAM_CONCLUSIONS = [
  "EFFECTIVE",
  "INEFFECTIVE",
  "NOT_TESTED",
] as const;
export type WorkProgramConclusion = (typeof WORK_PROGRAM_CONCLUSIONS)[number];

// ---- Selection ----------------------------------------------------------------

export interface LibraryProcedure {
  id: string;
  isActive: boolean;
}

export interface LibraryControl {
  id: string;
  processArea: string;
  isActive: boolean;
  isKeyControl: boolean;
  auditAreaId: string | null;
  /** Branch.type values this control applies to; empty = every branch. */
  branchTypes: string[];
  procedures: LibraryProcedure[];
}

export interface SelectionCriteria {
  /** Process areas chosen by the lead auditor; empty = every area. */
  processAreas: string[];
  /** The engagement's branch type (Branch.type), when it has a branch. */
  branchType: string | null;
  /** The engagement's AuditArea, when it has one. */
  auditAreaId: string | null;
  /** Procedure ids already in the engagement's work program. */
  existingProcedureIds: string[];
}

export interface SelectionResult {
  /** Test procedure ids to add, in library order, never duplicated. */
  procedureIds: string[];
  /** Controls contributing at least one new procedure. */
  controlIds: string[];
  /** Key controls pulled in although their area was not selected. */
  mandatoryKeyControlIds: string[];
}

function norm(value: string): string {
  return value.trim().toLowerCase();
}

/** Does a control apply to a branch of this type? Empty list = every branch. */
export function appliesToBranchType(
  branchTypes: string[],
  branchType: string | null,
): boolean {
  if (branchTypes.length === 0) return true;
  if (!branchType) return false;
  const wanted = norm(branchType);
  return branchTypes.some((t) => norm(t) === wanted);
}

/**
 * Which test procedures a standard work program for this engagement gets.
 *
 * A control is in scope when it is active, applies to the branch type, does
 * not name a different AuditArea from the engagement's, and its process area
 * was selected (or none were). Key controls receive mandatory testing (SDD):
 * an in-scope key control is included even when its area was not selected.
 * Procedures already in the program are skipped, so re-running is idempotent.
 */
export function selectProceduresForEngagement(
  controls: LibraryControl[],
  criteria: SelectionCriteria,
): SelectionResult {
  const areas = new Set(criteria.processAreas.map(norm));
  const existing = new Set(criteria.existingProcedureIds);
  const procedureIds: string[] = [];
  const controlIds: string[] = [];
  const mandatoryKeyControlIds: string[] = [];

  for (const control of controls) {
    if (!control.isActive) continue;
    if (!appliesToBranchType(control.branchTypes, criteria.branchType)) {
      continue;
    }
    if (
      control.auditAreaId &&
      criteria.auditAreaId &&
      control.auditAreaId !== criteria.auditAreaId
    ) {
      continue;
    }

    const areaSelected =
      areas.size === 0 || areas.has(norm(control.processArea));
    if (!areaSelected && !control.isKeyControl) continue;

    const fresh = control.procedures.filter(
      (p) => p.isActive && !existing.has(p.id),
    );
    if (fresh.length === 0) continue;

    for (const p of fresh) {
      existing.add(p.id);
      procedureIds.push(p.id);
    }
    controlIds.push(control.id);
    if (!areaSelected) mandatoryKeyControlIds.push(control.id);
  }

  return { procedureIds, controlIds, mandatoryKeyControlIds };
}

// ---- Execution ------------------------------------------------------------------

export interface WorkProgramUpdate {
  status: WorkProgramStatus;
  result: WorkProgramConclusion | null;
  findings: string | null;
  workpaperRef: string | null;
  actualSampleSize: number | null;
}

export type ValidationResult = { ok: true } | { ok: false; error: string };

/** True for an absolute http(s) URL — the only evidence links the UI renders as links. */
export function isHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Rules for saving one work-program item.
 *
 * - COMPLETED needs a conclusion; other statuses may not carry one, except
 *   that NOT_APPLICABLE may carry NOT_TESTED.
 * - EFFECTIVE and INEFFECTIVE need evidence (a workpaper reference).
 * - INEFFECTIVE needs a written finding, the basis of any observation raised.
 * - Sample size, when given, is a non-negative whole number.
 */
export function validateWorkProgramUpdate(
  update: WorkProgramUpdate,
): ValidationResult {
  const { status, result } = update;

  if (status === "COMPLETED" && !result) {
    return { ok: false, error: "Choose a conclusion before completing." };
  }
  if (status !== "COMPLETED" && result) {
    if (!(status === "NOT_APPLICABLE" && result === "NOT_TESTED")) {
      return {
        ok: false,
        error: "A conclusion can only be recorded on a completed test.",
      };
    }
  }
  if (
    (result === "EFFECTIVE" || result === "INEFFECTIVE") &&
    !update.workpaperRef?.trim()
  ) {
    return {
      ok: false,
      error: "Add the evidence link or workpaper reference.",
    };
  }
  if (result === "INEFFECTIVE" && !update.findings?.trim()) {
    return {
      ok: false,
      error: "Describe what failed for an ineffective control.",
    };
  }
  if (
    update.actualSampleSize !== null &&
    (!Number.isInteger(update.actualSampleSize) || update.actualSampleSize < 0)
  ) {
    return { ok: false, error: "Sample size must be a whole number." };
  }
  return { ok: true };
}

/** An observation may be raised once, from a completed INEFFECTIVE item. */
export function canRaiseObservation(item: {
  status: string;
  result: string | null;
  raisedObservationId: string | null;
}): boolean {
  return (
    item.status === "COMPLETED" &&
    item.result === "INEFFECTIVE" &&
    item.raisedObservationId === null
  );
}

export interface WorkProgramProgress {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  notApplicable: number;
  effective: number;
  ineffective: number;
  notTested: number;
}

export function summarizeWorkProgram(
  items: { status: string; result: string | null }[],
): WorkProgramProgress {
  const p: WorkProgramProgress = {
    total: items.length,
    pending: 0,
    inProgress: 0,
    completed: 0,
    notApplicable: 0,
    effective: 0,
    ineffective: 0,
    notTested: 0,
  };
  for (const item of items) {
    if (item.status === "PENDING") p.pending++;
    else if (item.status === "IN_PROGRESS") p.inProgress++;
    else if (item.status === "COMPLETED") p.completed++;
    else if (item.status === "NOT_APPLICABLE") p.notApplicable++;

    if (item.result === "EFFECTIVE") p.effective++;
    else if (
      item.result === "INEFFECTIVE" ||
      item.result === "PARTIALLY_EFFECTIVE"
    )
      p.ineffective++;
    else if (item.result === "NOT_TESTED") p.notTested++;
  }
  return p;
}
