"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ApplicationOption, DrDrillRow } from "@/data-access/is-audit";
import {
  cancelDrDrill,
  planDrDrill,
  recordDrDrillResult,
} from "@/actions/is-audit/dr-drills";
import type { PlanDrillInput } from "@/actions/is-audit/schemas";
import {
  BUTTON,
  CELL,
  FIELD_INPUT,
  FIELD_LABEL,
  HEADER_CELL,
  LINK_BUTTON,
  MUTED,
  PRIMARY_BUTTON,
  ROW,
  SidePanel,
  TABLE_HEAD,
  Tag,
  formatDay,
  useStatusLine,
} from "./shared";

const DRILL_TYPE_LABELS: Record<string, string> = {
  FULL_SWITCHOVER: "Full switchover",
  PARTIAL: "Partial",
  TABLETOP: "Tabletop",
};

type Panel = { kind: "plan" } | { kind: "record"; drill: DrDrillRow } | null;

function minutes(value: number | null): string {
  if (value === null) return "—";
  if (value < 60) return `${value} min`;
  const h = Math.floor(value / 60);
  const m = value % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function DrDrillRegister({
  drills,
  applications,
  canManage,
}: {
  drills: DrDrillRow[];
  applications: ApplicationOption[];
  canManage: boolean;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const [panel, setPanel] = React.useState<Panel>(null);
  const [saving, setSaving] = React.useState(false);
  const closePanel = React.useCallback(() => setPanel(null), []);

  // Plan form
  const [applicationId, setApplicationId] = React.useState(
    applications[0]?.id ?? "",
  );
  const [drillType, setDrillType] = React.useState("FULL_SWITCHOVER");
  const [plannedDate, setPlannedDate] = React.useState("");
  const [rtoTarget, setRtoTarget] = React.useState("120");
  const [rpoTarget, setRpoTarget] = React.useState("15");
  const [scope, setScope] = React.useState("");

  // Record form
  const [conductedDate, setConductedDate] = React.useState("");
  const [rtoAchieved, setRtoAchieved] = React.useState("");
  const [rpoAchieved, setRpoAchieved] = React.useState("");
  const [issues, setIssues] = React.useState("");

  async function plan() {
    setSaving(true);
    const result = await planDrDrill({
      applicationId,
      drillType: drillType as PlanDrillInput["drillType"],
      plannedDate,
      rtoTargetMinutes: Number(rtoTarget),
      rpoTargetMinutes: Number(rpoTarget),
      scope,
    });
    setSaving(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show("Drill planned.");
    setPanel(null);
    router.refresh();
  }

  async function record(drill: DrDrillRow) {
    setSaving(true);
    const result = await recordDrDrillResult({
      drillId: drill.id,
      conductedDate,
      rtoAchievedMinutes: Number(rtoAchieved),
      rpoAchievedMinutes: Number(rpoAchieved),
      issues,
    });
    setSaving(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(
      `Recorded: ${result.data.outcome.replace(/_/g, " ").toLowerCase()}.`,
    );
    setPanel(null);
    router.refresh();
  }

  async function cancel(drill: DrDrillRow) {
    const result = await cancelDrDrill(drill.id);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show("Drill cancelled.");
    router.refresh();
  }

  function openRecord(drill: DrDrillRow) {
    setConductedDate("");
    setRtoAchieved("");
    setRpoAchieved("");
    setIssues("");
    setPanel({ kind: "record", drill });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className={`text-[13px] ${MUTED}`}>
          Plan drills per application, then record the RTO and RPO achieved
          against target. A conducted drill updates the application&apos;s last
          DR test date.
        </p>
        {canManage && (
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={applications.length === 0}
            onClick={() => setPanel({ kind: "plan" })}
          >
            Plan drill
          </button>
        )}
      </div>

      {drills.length === 0 ? (
        <p
          className={`border-t border-[color:hsl(var(--foreground))] py-4 text-[13px] ${MUTED}`}
        >
          {applications.length === 0
            ? "Add applications to the inventory before planning DR drills."
            : "No DR drills recorded."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className={TABLE_HEAD}>
                <th scope="col" className={HEADER_CELL}>
                  Application
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Planned
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Conducted
                </th>
                <th scope="col" className={`${HEADER_CELL} text-right`}>
                  RTO target / achieved
                </th>
                <th scope="col" className={`${HEADER_CELL} text-right`}>
                  RPO target / achieved
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Outcome
                </th>
                {canManage && (
                  <th scope="col" className={HEADER_CELL}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {drills.map((d) => (
                <tr key={d.id} className={ROW}>
                  <td className={CELL}>
                    <div className="text-[14px]">{d.applicationName}</div>
                    <div className={`text-[12.5px] ${MUTED}`}>
                      {DRILL_TYPE_LABELS[d.drillType] ?? d.drillType}
                      {d.issues ? ` · issues: ${d.issues}` : ""}
                    </div>
                  </td>
                  <td className={CELL}>
                    {formatDay(d.plannedDate)}
                    {d.overdue && (
                      <div className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--destructive))] uppercase">
                        Overdue
                      </div>
                    )}
                  </td>
                  <td className={CELL}>{formatDay(d.conductedDate)}</td>
                  <td className={`${CELL} text-right`}>
                    {minutes(d.rtoTargetMinutes)} /{" "}
                    {minutes(d.rtoAchievedMinutes)}
                  </td>
                  <td className={`${CELL} text-right`}>
                    {minutes(d.rpoTargetMinutes)} /{" "}
                    {minutes(d.rpoAchievedMinutes)}
                  </td>
                  <td className={CELL}>
                    {d.outcome ? (
                      <Tag value={d.outcome} />
                    ) : (
                      <span className={`text-[12.5px] ${MUTED}`}>
                        {d.status.toLowerCase()}
                      </span>
                    )}
                  </td>
                  {canManage && (
                    <td className={`${CELL} whitespace-nowrap`}>
                      {d.status === "PLANNED" && (
                        <>
                          <button
                            type="button"
                            className={LINK_BUTTON}
                            onClick={() => openRecord(d)}
                          >
                            Record result
                          </button>
                          <button
                            type="button"
                            className={`${LINK_BUTTON} ml-3`}
                            onClick={() => void cancel(d)}
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {panel?.kind === "plan" && (
        <SidePanel label="Plan DR drill" onClose={closePanel}>
          <label htmlFor="dr-app" className={FIELD_LABEL}>
            Application
            <select
              id="dr-app"
              className={FIELD_INPUT}
              value={applicationId}
              onChange={(e) => setApplicationId(e.target.value)}
            >
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.appName}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="dr-type" className={FIELD_LABEL}>
            Drill type
            <select
              id="dr-type"
              className={FIELD_INPUT}
              value={drillType}
              onChange={(e) => setDrillType(e.target.value)}
            >
              {Object.entries(DRILL_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="dr-date" className={FIELD_LABEL}>
            Planned date
            <input
              id="dr-date"
              type="date"
              className={FIELD_INPUT}
              value={plannedDate}
              onChange={(e) => setPlannedDate(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="dr-rto" className={FIELD_LABEL}>
              RTO target (minutes)
              <input
                id="dr-rto"
                inputMode="numeric"
                className={FIELD_INPUT}
                value={rtoTarget}
                onChange={(e) => setRtoTarget(e.target.value)}
              />
            </label>
            <label htmlFor="dr-rpo" className={FIELD_LABEL}>
              RPO target (minutes)
              <input
                id="dr-rpo"
                inputMode="numeric"
                className={FIELD_INPUT}
                value={rpoTarget}
                onChange={(e) => setRpoTarget(e.target.value)}
              />
            </label>
          </div>
          <label htmlFor="dr-scope" className={FIELD_LABEL}>
            Scope
            <textarea
              id="dr-scope"
              rows={3}
              className={FIELD_INPUT}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            />
          </label>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={saving || !applicationId || !plannedDate}
              onClick={() => void plan()}
            >
              {saving ? "Saving…" : "Plan"}
            </button>
            <button type="button" className={BUTTON} onClick={closePanel}>
              Cancel
            </button>
          </div>
        </SidePanel>
      )}

      {panel?.kind === "record" && (
        <SidePanel label="Record drill result" onClose={closePanel}>
          <p className={`mt-2 text-[13px] ${MUTED}`}>
            {panel.drill.applicationName} · targets RTO{" "}
            {minutes(panel.drill.rtoTargetMinutes)}, RPO{" "}
            {minutes(panel.drill.rpoTargetMinutes)}
          </p>
          <label htmlFor="dr-conducted" className={FIELD_LABEL}>
            Conducted on
            <input
              id="dr-conducted"
              type="date"
              className={FIELD_INPUT}
              value={conductedDate}
              onChange={(e) => setConductedDate(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="dr-rto-achieved" className={FIELD_LABEL}>
              RTO achieved (minutes)
              <input
                id="dr-rto-achieved"
                inputMode="numeric"
                className={FIELD_INPUT}
                value={rtoAchieved}
                onChange={(e) => setRtoAchieved(e.target.value)}
              />
            </label>
            <label htmlFor="dr-rpo-achieved" className={FIELD_LABEL}>
              RPO achieved (minutes)
              <input
                id="dr-rpo-achieved"
                inputMode="numeric"
                className={FIELD_INPUT}
                value={rpoAchieved}
                onChange={(e) => setRpoAchieved(e.target.value)}
              />
            </label>
          </div>
          <label htmlFor="dr-issues" className={FIELD_LABEL}>
            Issues observed
            <textarea
              id="dr-issues"
              rows={3}
              className={FIELD_INPUT}
              value={issues}
              onChange={(e) => setIssues(e.target.value)}
            />
          </label>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={
                saving ||
                !conductedDate ||
                rtoAchieved === "" ||
                rpoAchieved === ""
              }
              onClick={() => void record(panel.drill)}
            >
              {saving ? "Saving…" : "Record"}
            </button>
            <button type="button" className={BUTTON} onClick={closePanel}>
              Cancel
            </button>
          </div>
        </SidePanel>
      )}
      {status.node}
    </div>
  );
}
