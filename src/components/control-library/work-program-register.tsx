"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  generateWorkProgram,
  raiseObservationFromWorkProgramItem,
  removeWorkProgramItem,
  updateWorkProgramItem,
} from "@/actions/control-library/work-program";
import type { WorkProgramRow } from "@/data-access/control-library";
import {
  canRaiseObservation,
  isHttpUrl,
  summarizeWorkProgram,
  validateWorkProgramUpdate,
  WORK_PROGRAM_CONCLUSIONS,
  WORK_PROGRAM_STATUSES,
  type WorkProgramConclusion,
  type WorkProgramStatus,
} from "@/lib/work-program-engine";
import { cn } from "@/lib/utils";
import {
  ConclusionWord,
  FIELD_INPUT,
  FIELD_LABEL,
  LINK_BUTTON,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SidePanel,
  TAG,
  humanize,
  useStatusLine,
  type StatusTone,
} from "./ui";

interface Option {
  id: string;
  label: string;
}

const STATUS_LABEL: Record<WorkProgramStatus, string> = {
  PENDING: "Not started",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  NOT_APPLICABLE: "Not applicable",
};

const CONCLUSION_LABEL: Record<WorkProgramConclusion, string> = {
  EFFECTIVE: "Effective",
  INEFFECTIVE: "Ineffective",
  NOT_TESTED: "Not tested",
};

function StatusWord({ status }: { status: string }) {
  const label = STATUS_LABEL[status as WorkProgramStatus] ?? status;
  return (
    <span
      className={cn(
        "text-[11px] tracking-[0.06em] uppercase",
        status === "COMPLETED"
          ? "text-[color:hsl(var(--foreground))]"
          : status === "IN_PROGRESS"
            ? "text-[color:hsl(var(--primary))]"
            : "text-[color:hsl(var(--muted-foreground))]",
      )}
    >
      {label}
    </span>
  );
}

export function WorkProgramRegister({
  engagementId,
  items,
  assignees,
  modules,
  processAreas,
  canPlan,
  canExecute,
  canRaise,
  closed,
  currentUserId,
}: {
  engagementId: string;
  items: WorkProgramRow[];
  assignees: Option[];
  modules: Option[];
  processAreas: string[];
  canPlan: boolean;
  canExecute: boolean;
  canRaise: boolean;
  closed: boolean;
  currentUserId: string;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [raising, setRaising] = React.useState<WorkProgramRow | null>(null);
  const [selectedAreas, setSelectedAreas] = React.useState<string[]>([]);
  const [generating, setGenerating] = React.useState(false);
  const [mineOnly, setMineOnly] = React.useState(false);

  const progress = summarizeWorkProgram(items);
  const assigneeName = new Map(assignees.map((a) => [a.id, a.label]));
  const visible = mineOnly
    ? items.filter((i) => i.assignedToId === currentUserId)
    : items;

  // Group rows under their control, keeping the DAL's control-code order.
  const groups: {
    control: WorkProgramRow["testProcedure"]["control"];
    rows: WorkProgramRow[];
  }[] = [];
  for (const item of visible) {
    const control = item.testProcedure.control;
    const last = groups[groups.length - 1];
    if (last && last.control.id === control.id) last.rows.push(item);
    else groups.push({ control, rows: [item] });
  }

  async function generate() {
    setGenerating(true);
    const result = await generateWorkProgram({
      engagementId,
      processAreas: selectedAreas,
    });
    setGenerating(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    const { created, mandatoryKeyControls } = result.data;
    status.show(
      created === 0
        ? "Nothing to add: every applicable test is already in the program."
        : `Added ${created} test${created === 1 ? "" : "s"}${
            mandatoryKeyControls > 0
              ? `, including ${mandatoryKeyControls} key control${mandatoryKeyControls === 1 ? "" : "s"} outside the chosen areas`
              : ""
          }.`,
    );
    router.refresh();
  }

  async function remove(item: WorkProgramRow) {
    const result = await removeWorkProgramItem({ itemId: item.id });
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show("Removed from the program.");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-medium">Work program</h2>
          <p className="text-[13px] text-[color:hsl(var(--muted-foreground))] tabular-nums">
            {progress.total} test{progress.total === 1 ? "" : "s"} ·{" "}
            {progress.completed + progress.notApplicable} done ·{" "}
            <span className="text-[color:hsl(var(--success))]">
              {progress.effective} effective
            </span>{" "}
            ·{" "}
            <span className="text-[color:hsl(var(--destructive))]">
              {progress.ineffective} ineffective
            </span>{" "}
            · {progress.notTested} not tested
          </p>
        </div>
        {items.length > 0 && (
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={(e) => setMineOnly(e.target.checked)}
              className="accent-[color:hsl(var(--primary))]"
            />
            Assigned to me
          </label>
        )}
      </div>

      {canPlan && !closed && (
        <section className="border-t border-[color:hsl(var(--foreground))] pt-3">
          <h3 className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            {items.length === 0
              ? "Generate the standard work program"
              : "Add tests from the control library"}
          </h3>
          <p className="mt-1 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
            Active controls that apply to this branch type and audit area. Key
            controls are always included. Tests already in the program are
            skipped.
          </p>
          {processAreas.length > 0 ? (
            <fieldset className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
              <legend className="sr-only">Process areas</legend>
              {processAreas.map((a) => (
                <label key={a} className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={selectedAreas.includes(a)}
                    onChange={(e) =>
                      setSelectedAreas((s) =>
                        e.target.checked ? [...s, a] : s.filter((x) => x !== a),
                      )
                    }
                    className="accent-[color:hsl(var(--primary))]"
                  />
                  {humanize(a)}
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="mt-2 text-[13px]">
              The control library is empty.{" "}
              <Link
                href="/controls"
                className="text-[color:hsl(var(--primary))] underline"
              >
                Add controls
              </Link>
            </p>
          )}
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={() => void generate()}
              disabled={generating || processAreas.length === 0}
              className={PRIMARY_BUTTON}
            >
              {generating
                ? "Generating…"
                : items.length === 0
                  ? "Generate work program"
                  : "Add tests"}
            </button>
            <span className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
              {selectedAreas.length === 0
                ? "No area ticked: every process area."
                : `${selectedAreas.length} area${selectedAreas.length === 1 ? "" : "s"} ticked.`}
            </span>
          </div>
        </section>
      )}

      {closed && (
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          This engagement is closed. The work program is read-only.
        </p>
      )}

      {items.length === 0 ? (
        <p className="border-t border-[color:hsl(var(--border))] py-6 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          No work program yet.
          {!canPlan &&
            " The lead auditor generates it from the control library."}
        </p>
      ) : (
        <div className="border-t border-[color:hsl(var(--foreground))]">
          {groups.map(({ control, rows }) => (
            <section key={control.id}>
              <div className="flex items-baseline gap-3 border-b border-[color:hsl(var(--border-strong))] pt-4 pb-1">
                <Link
                  href={`/controls/${control.id}`}
                  className="text-[13px] text-[color:hsl(var(--primary))] tabular-nums underline"
                >
                  {control.controlCode}
                </Link>
                {control.isKeyControl && (
                  <span
                    className={`${TAG} border-[color:hsl(var(--primary))] text-[color:hsl(var(--primary))]`}
                  >
                    Key
                  </span>
                )}
                <span className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
                  {humanize(control.processArea)}
                  {control.controlObjective && ` — ${control.controlObjective}`}
                </span>
              </div>
              {rows.map((item) => {
                const open = openId === item.id;
                const mayEdit =
                  canExecute &&
                  !closed &&
                  (canPlan ||
                    item.assignedToId === null ||
                    item.assignedToId === currentUserId ||
                    assigneeName.has(currentUserId));
                return (
                  <div
                    key={item.id}
                    className="border-b border-[color:hsl(var(--border))]"
                  >
                    <div className="grid grid-cols-[1fr_auto] items-start gap-3 py-2 sm:grid-cols-[1fr_160px_120px_110px_auto]">
                      <div>
                        <div className="text-[14px]">
                          {item.testProcedure.procedureCode && (
                            <span className="mr-2 text-[13px] tabular-nums">
                              {item.testProcedure.procedureCode}
                            </span>
                          )}
                          {item.testProcedure.name}
                        </div>
                        <span className="text-[12px] text-[color:hsl(var(--muted-foreground))]">
                          {item.testProcedure.testType === "DESIGN"
                            ? "Design effectiveness"
                            : "Operating effectiveness"}
                        </span>
                      </div>
                      <div className="hidden text-[13px] sm:block">
                        {item.assignedToId
                          ? (assigneeName.get(item.assignedToId) ??
                            "Former member")
                          : "Unassigned"}
                      </div>
                      <div className="hidden sm:block">
                        <StatusWord status={item.status} />
                      </div>
                      <div className="hidden sm:block">
                        <ConclusionWord result={item.result} />
                        {item.raisedObservationId && (
                          <div className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
                            Observation raised
                          </div>
                        )}
                      </div>
                      <div className="flex gap-3">
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => setOpenId(open ? null : item.id)}
                          className={LINK_BUTTON}
                        >
                          {open ? "Close" : mayEdit ? "Record" : "View"}
                        </button>
                        {canPlan &&
                          !closed &&
                          item.status === "PENDING" &&
                          !item.result && (
                            <button
                              type="button"
                              onClick={() => void remove(item)}
                              className={LINK_BUTTON}
                            >
                              Remove
                            </button>
                          )}
                      </div>
                    </div>
                    {open && (
                      <ExecutionBand
                        item={item}
                        assignees={assignees}
                        canPlan={canPlan && !closed}
                        editable={mayEdit}
                        canRaise={canRaise && !closed}
                        onRaise={() => setRaising(item)}
                        onStatus={status.show}
                      />
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {raising && (
        <RaiseObservationPanel
          item={raising}
          modules={modules}
          onClose={() => setRaising(null)}
          onStatus={status.show}
        />
      )}
      {status.node}
    </div>
  );
}

function ExecutionBand({
  item,
  assignees,
  canPlan,
  editable,
  canRaise,
  onRaise,
  onStatus,
}: {
  item: WorkProgramRow;
  assignees: Option[];
  canPlan: boolean;
  editable: boolean;
  canRaise: boolean;
  onRaise: () => void;
  onStatus: (text: string, tone?: StatusTone) => void;
}) {
  const router = useRouter();
  const p = item.testProcedure;
  const [assignedToId, setAssignedToId] = React.useState(
    item.assignedToId ?? "",
  );
  const [itemStatus, setItemStatus] = React.useState<WorkProgramStatus>(
    (WORK_PROGRAM_STATUSES as readonly string[]).includes(item.status)
      ? (item.status as WorkProgramStatus)
      : "PENDING",
  );
  const [result, setResult] = React.useState<WorkProgramConclusion | null>(
    item.result === "PARTIALLY_EFFECTIVE"
      ? "INEFFECTIVE"
      : (WORK_PROGRAM_CONCLUSIONS as readonly string[]).includes(
            item.result ?? "",
          )
        ? (item.result as WorkProgramConclusion)
        : null,
  );
  const [sampleSize, setSampleSize] = React.useState(
    item.actualSampleSize === null ? "" : String(item.actualSampleSize),
  );
  const [workpaperRef, setWorkpaperRef] = React.useState(
    item.workpaperRef ?? "",
  );
  const [findings, setFindings] = React.useState(item.findings ?? "");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const groupName = React.useId();

  function chooseConclusion(value: WorkProgramConclusion) {
    setResult(value);
    // A conclusion completes the test; "not tested" may also close it as N/A.
    if (itemStatus !== "COMPLETED" && itemStatus !== "NOT_APPLICABLE") {
      setItemStatus("COMPLETED");
    }
  }

  async function save() {
    const size = sampleSize.trim();
    if (size && !/^\d+$/.test(size)) {
      setError("Sample size must be a whole number.");
      return;
    }
    const update = {
      status: itemStatus,
      result:
        itemStatus === "COMPLETED" ||
        (itemStatus === "NOT_APPLICABLE" && result === "NOT_TESTED")
          ? result
          : null,
      findings: findings.trim() || null,
      workpaperRef: workpaperRef.trim() || null,
      actualSampleSize: size ? Number(size) : null,
    };
    const check = validateWorkProgramUpdate(update);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setSaving(true);
    setError(null);
    const res = await updateWorkProgramItem({
      itemId: item.id,
      assignedToId: assignedToId || null,
      ...update,
    });
    setSaving(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    onStatus("Saved.");
    router.refresh();
  }

  const findingRequired = result === "INEFFECTIVE" && !findings.trim();
  const raisable = canRaise && canRaiseObservation(item);

  return (
    <div className="mb-3 grid grid-cols-1 gap-6 border-t border-[color:hsl(var(--border))] pt-3 pb-2 lg:grid-cols-2">
      <div className="space-y-2 text-[13px]">
        <div>
          <div className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            Test steps
          </div>
          <p className="whitespace-pre-line">{p.description}</p>
        </div>
        <div>
          <div className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            Sample
          </div>
          <p>
            {[
              p.sampleMethodology && humanize(p.sampleMethodology),
              p.sampleSize !== null && `${p.sampleSize} items suggested`,
            ]
              .filter(Boolean)
              .join(" · ") || "No sample set"}
          </p>
          {p.sampleGuidance && (
            <p className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
              {p.sampleGuidance}
            </p>
          )}
        </div>
        {p.expectedEvidence && (
          <div>
            <div className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
              Expected evidence
            </div>
            <p>{p.expectedEvidence}</p>
          </div>
        )}
        {p.passCriteria && (
          <div>
            <div className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
              Pass criteria
            </div>
            <p>{p.passCriteria}</p>
          </div>
        )}
      </div>

      <div>
        {!editable ? (
          <div className="space-y-2 text-[13px]">
            <ConclusionWord result={item.result} />
            <p>{item.findings ?? "No finding recorded."}</p>
            {item.actualSampleSize !== null && (
              <p className="tabular-nums">
                Sample tested: {item.actualSampleSize}
              </p>
            )}
            {item.workpaperRef &&
              (isHttpUrl(item.workpaperRef) ? (
                <a
                  href={item.workpaperRef}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[color:hsl(var(--primary))] underline"
                >
                  Evidence
                </a>
              ) : (
                <p>Workpaper: {item.workpaperRef}</p>
              ))}
          </div>
        ) : (
          <div>
            {canPlan && (
              <label className="block text-[13px]">
                Assigned to
                <select
                  value={assignedToId}
                  onChange={(e) => setAssignedToId(e.target.value)}
                  className={FIELD_INPUT}
                >
                  <option value="">Unassigned</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={FIELD_LABEL}>
              Status
              <select
                value={itemStatus}
                onChange={(e) => {
                  const next = e.target.value as WorkProgramStatus;
                  setItemStatus(next);
                  if (next === "PENDING" || next === "IN_PROGRESS") {
                    setResult(null);
                  }
                }}
                className={FIELD_INPUT}
              >
                {WORK_PROGRAM_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="mt-3">
              <legend className="text-[13px]">Conclusion</legend>
              <div role="radiogroup" className="mt-1 flex flex-wrap gap-4">
                {WORK_PROGRAM_CONCLUSIONS.map((c) => (
                  <label
                    key={c}
                    className="flex items-center gap-2 text-[13px]"
                  >
                    <input
                      type="radio"
                      name={groupName}
                      checked={result === c}
                      onChange={() => chooseConclusion(c)}
                      className="accent-[color:hsl(var(--primary))]"
                    />
                    {CONCLUSION_LABEL[c]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-[120px_1fr] gap-3">
              <label className={FIELD_LABEL}>
                Sample tested
                <input
                  inputMode="numeric"
                  value={sampleSize}
                  onChange={(e) => setSampleSize(e.target.value)}
                  className={`${FIELD_INPUT} tabular-nums`}
                />
              </label>
              <label className={FIELD_LABEL}>
                Evidence link or workpaper reference
                <input
                  value={workpaperRef}
                  maxLength={500}
                  onChange={(e) => setWorkpaperRef(e.target.value)}
                  placeholder="https://… or WP-CASH-04"
                  className={FIELD_INPUT}
                />
              </label>
            </div>
            <label className={FIELD_LABEL}>
              Finding
              <textarea
                rows={3}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
                aria-required={result === "INEFFECTIVE"}
                className={cn(
                  FIELD_INPUT,
                  findingRequired &&
                    "border-l-2 border-l-[color:hsl(var(--warning))]",
                )}
              />
            </label>
            {findingRequired && (
              <p className="mt-1 text-[11px] tracking-[0.06em] text-[color:hsl(var(--warning))] uppercase">
                Finding due
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="mt-2 text-[13px] text-[color:hsl(var(--destructive))]"
              >
                {error}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className={PRIMARY_BUTTON}
              >
                {saving ? "Saving…" : "Save"}
              </button>
              {raisable && (
                <button
                  type="button"
                  onClick={onRaise}
                  className={SECONDARY_BUTTON}
                >
                  Raise observation
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RaiseObservationPanel({
  item,
  modules,
  onClose,
  onStatus,
}: {
  item: WorkProgramRow;
  modules: Option[];
  onClose: () => void;
  onStatus: (text: string, tone?: StatusTone) => void;
}) {
  const router = useRouter();
  const code = item.testProcedure.control.controlCode;
  const [moduleId, setModuleId] = React.useState(modules[0]?.id ?? "");
  const [severity, setSeverity] = React.useState<
    "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"
  >(item.testProcedure.control.isKeyControl ? "HIGH" : "MEDIUM");
  const [pertainsTo, setPertainsTo] = React.useState<
    "FINANCE" | "OPERATIONS" | "LEGAL_RECOVERY" | "HR" | "IT"
  >("OPERATIONS");
  const [title, setTitle] = React.useState(
    `Control ${code} not operating effectively`,
  );
  const [recommendation, setRecommendation] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await raiseObservationFromWorkProgramItem({
      itemId: item.id,
      moduleId,
      severity,
      pertainsTo,
      title,
      recommendation,
    });
    setSaving(false);
    if (!res.success) {
      setError(res.error);
      return;
    }
    onStatus("Observation raised as a draft.");
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label={`Raise observation from ${code}`} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="mt-3 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          The finding, test and evidence become the observation&apos;s
          description. Branch, audit area and engagement come from this
          engagement. It starts as a draft for review.
        </p>
        <p className="mt-2 border-l-2 border-[color:hsl(var(--border-strong))] pl-2 text-[13px]">
          {item.findings}
        </p>
        <label className={FIELD_LABEL}>
          Audit module
          <select
            required
            value={moduleId}
            onChange={(e) => setModuleId(e.target.value)}
            className={FIELD_INPUT}
          >
            {modules.length === 0 && (
              <option value="">No active modules</option>
            )}
            {modules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={FIELD_LABEL}>
            Severity
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as typeof severity)}
              className={FIELD_INPUT}
            >
              {(["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const).map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </select>
          </label>
          <label className={FIELD_LABEL}>
            Pertains to
            <select
              value={pertainsTo}
              onChange={(e) =>
                setPertainsTo(e.target.value as typeof pertainsTo)
              }
              className={FIELD_INPUT}
            >
              {(
                ["FINANCE", "OPERATIONS", "LEGAL_RECOVERY", "HR", "IT"] as const
              ).map((s) => (
                <option key={s} value={s}>
                  {s === "IT" || s === "HR" ? s : humanize(s)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={FIELD_LABEL}>
          Title
          <input
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Recommendation
          <textarea
            required
            rows={3}
            value={recommendation}
            onChange={(e) => setRecommendation(e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        {error && (
          <p
            role="alert"
            className="mt-3 text-[13px] text-[color:hsl(var(--destructive))]"
          >
            {error}
          </p>
        )}
        <div className="mt-4">
          <button
            type="submit"
            disabled={saving || !moduleId}
            className={PRIMARY_BUTTON}
          >
            {saving ? "Raising…" : "Raise observation"}
          </button>
        </div>
      </form>
    </SidePanel>
  );
}
