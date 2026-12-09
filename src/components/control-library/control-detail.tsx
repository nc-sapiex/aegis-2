"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setControlActive } from "@/actions/control-library/controls";
import { removeTestProcedure } from "@/actions/control-library/procedures";
import type {
  ControlFormOptions,
  ControlTestHistoryRow,
} from "@/data-access/control-library";
import { isHttpUrl } from "@/lib/work-program-engine";
import { formatDate } from "@/lib/utils";
import { ControlPanel, type ControlFormValues } from "./control-panel";
import {
  EMPTY_PROCEDURE,
  ProcedurePanel,
  type ProcedureFormValues,
} from "./procedure-panel";
import {
  CELL,
  ConclusionWord,
  HEADER_CELL,
  LINK_BUTTON,
  SECONDARY_BUTTON,
  TAG,
  humanize,
  useStatusLine,
} from "./ui";

export interface ControlDetailProcedure {
  id: string;
  procedureCode: string | null;
  name: string;
  testType: string;
  description: string;
  sampleMethodology: string | null;
  sampleSize: number | null;
  sampleGuidance: string | null;
  expectedEvidence: string | null;
  passCriteria: string | null;
  isActive: boolean;
}

export interface ControlDetailData {
  form: ControlFormValues;
  isActive: boolean;
  riskStatement: string | null;
  auditAreaName: string | null;
  procedures: ControlDetailProcedure[];
}

export function ControlDetail({
  control,
  history,
  options,
  canManage,
}: {
  control: ControlDetailData;
  history: ControlTestHistoryRow[];
  options: ControlFormOptions;
  canManage: boolean;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const [editing, setEditing] = React.useState(false);
  const [procedure, setProcedure] = React.useState<ProcedureFormValues | null>(
    null,
  );
  const f = control.form;
  const controlId = f.controlId as string;

  async function toggleActive() {
    const result = await setControlActive({
      controlId,
      isActive: !control.isActive,
    });
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(result.data.isActive ? "Reinstated." : "Retired.");
    router.refresh();
  }

  async function remove(p: ControlDetailProcedure) {
    const result = await removeTestProcedure({ procedureId: p.id });
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(
      result.data.retired
        ? "Used in a work program, so retired instead of removed."
        : "Removed.",
    );
    router.refresh();
  }

  const facts: [string, React.ReactNode][] = [
    ["Process area", humanize(f.processArea)],
    ["Type", humanize(f.controlType)],
    [
      "Frequency",
      f.frequency === "TRANSACTION" ? "Per transaction" : humanize(f.frequency),
    ],
    ["Owner", f.owner || "—"],
    ["Linked risk", control.riskStatement ?? "—"],
    ["Audit area", control.auditAreaName ?? "Any"],
    [
      "Branch types",
      f.branchTypes.length ? f.branchTypes.join(", ") : "Every branch",
    ],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[27px]">{f.controlCode}</h1>
          <div className="mt-1 flex gap-1">
            {f.isKeyControl && (
              <span
                className={`${TAG} border-[color:hsl(var(--primary))] text-[color:hsl(var(--primary))]`}
              >
                Key control
              </span>
            )}
            {!control.isActive && (
              <span
                className={`${TAG} border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--muted-foreground))]`}
              >
                Retired
              </span>
            )}
          </div>
        </div>
        {canManage && (
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className={SECONDARY_BUTTON}
            >
              Edit control
            </button>
            <button
              type="button"
              onClick={() => void toggleActive()}
              className={SECONDARY_BUTTON}
            >
              {control.isActive ? "Retire" : "Reinstate"}
            </button>
          </div>
        )}
      </div>

      <section className="border-t border-[color:hsl(var(--foreground))] pt-3">
        <p className="text-[16px]">{f.controlObjective}</p>
        <p className="mt-2 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          {f.description}
        </p>
        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div
              key={label}
              className="flex gap-2 border-b border-[color:hsl(var(--border))] py-1"
            >
              <dt className="w-32 shrink-0 text-[color:hsl(var(--muted-foreground))]">
                {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <div className="flex items-end justify-between border-b border-[color:hsl(var(--foreground))] pb-1">
          <h2 className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            Test procedures · {control.procedures.length}
          </h2>
          {canManage && (
            <button
              type="button"
              onClick={() => setProcedure(EMPTY_PROCEDURE)}
              className={LINK_BUTTON}
            >
              Add test procedure
            </button>
          )}
        </div>
        {control.procedures.length === 0 ? (
          <p className="py-4 text-[13px] text-[color:hsl(var(--muted-foreground))]">
            No test procedures yet. A control without one adds nothing to a work
            program.
          </p>
        ) : (
          <ul>
            {control.procedures.map((p) => (
              <li
                key={p.id}
                className="border-b border-[color:hsl(var(--border))] py-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-[14px]">
                    {p.procedureCode && (
                      <span className="mr-2 text-[13px] tabular-nums">
                        {p.procedureCode}
                      </span>
                    )}
                    {p.name}
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`${TAG} border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--muted-foreground))]`}
                    >
                      {p.testType === "DESIGN" ? "Design" : "Operating"}
                    </span>
                    {!p.isActive && (
                      <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
                        Retired
                      </span>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          className={LINK_BUTTON}
                          onClick={() =>
                            setProcedure({
                              procedureId: p.id,
                              procedureCode: p.procedureCode ?? "",
                              name: p.name,
                              testType:
                                p.testType === "DESIGN"
                                  ? "DESIGN"
                                  : "OPERATING",
                              description: p.description,
                              sampleMethodology: p.sampleMethodology ?? "",
                              sampleSize:
                                p.sampleSize === null
                                  ? ""
                                  : String(p.sampleSize),
                              sampleGuidance: p.sampleGuidance ?? "",
                              expectedEvidence: p.expectedEvidence ?? "",
                              passCriteria: p.passCriteria ?? "",
                            })
                          }
                        >
                          Edit
                        </button>
                        {p.isActive && (
                          <button
                            type="button"
                            className={LINK_BUTTON}
                            onClick={() => void remove(p)}
                          >
                            Remove
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <p className="mt-1 text-[13px] whitespace-pre-line">
                  {p.description}
                </p>
                <p className="mt-1 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
                  Sample:{" "}
                  {[
                    p.sampleMethodology && humanize(p.sampleMethodology),
                    p.sampleSize !== null && `${p.sampleSize} items`,
                    p.sampleGuidance,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "not set"}
                  {p.passCriteria && ` — Pass: ${p.passCriteria}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="border-b border-[color:hsl(var(--foreground))] pb-1 text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
          Test results · {history.length}
        </h2>
        {history.length === 0 ? (
          <p className="py-4 text-[13px] text-[color:hsl(var(--muted-foreground))]">
            Not tested in any engagement yet.
          </p>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[color:hsl(var(--foreground))]">
                <th className={HEADER_CELL}>Engagement</th>
                <th className={HEADER_CELL}>Test</th>
                <th className={HEADER_CELL}>Conclusion</th>
                <th className={HEADER_CELL}>Finding</th>
                <th className={HEADER_CELL}>Concluded</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr
                  key={h.id}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={CELL}>
                    <Link
                      href={`/audit-execution/${h.engagementId}/rbia/work-program`}
                      className="text-[color:hsl(var(--primary))] underline"
                    >
                      {h.engagement.branch?.name ??
                        h.engagement.auditNumber ??
                        "Engagement"}
                    </Link>
                  </td>
                  <td className={CELL}>{h.testProcedure.name}</td>
                  <td className={CELL}>
                    <ConclusionWord result={h.result} />
                  </td>
                  <td className={CELL}>
                    {h.findings ?? "—"}
                    {isHttpUrl(h.workpaperRef) && (
                      <>
                        {" "}
                        <a
                          href={h.workpaperRef as string}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[color:hsl(var(--primary))] underline"
                        >
                          Evidence
                        </a>
                      </>
                    )}
                  </td>
                  <td className={`${CELL} whitespace-nowrap tabular-nums`}>
                    {h.completedAt ? formatDate(h.completedAt) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editing && (
        <ControlPanel
          initial={f}
          options={options}
          onClose={() => setEditing(false)}
          onStatus={status.show}
        />
      )}
      {procedure && (
        <ProcedurePanel
          controlId={controlId}
          controlCode={f.controlCode}
          initial={procedure}
          onClose={() => setProcedure(null)}
          onStatus={status.show}
        />
      )}
      {status.node}
    </div>
  );
}
