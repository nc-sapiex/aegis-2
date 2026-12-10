"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type {
  ApplicationOption,
  VendorAssessmentRow,
} from "@/data-access/is-audit";
import { saveVendorAssessment } from "@/actions/is-audit/vendors";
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
  TriStateSelect,
  formatDay,
  toDateInput,
  useStatusLine,
} from "./shared";

type Draft = {
  id?: string;
  vendorName: string;
  applicationId: string;
  contractStart: string;
  contractEnd: string;
  slaCompliance: string;
  rightToAudit: boolean | null;
  dataLocalised: boolean | null;
  exitPlan: boolean | null;
  bcpTested: boolean | null;
  securityCertified: boolean | null;
  subcontracting: boolean | null;
  nextReviewDate: string;
  findings: string;
  mitigations: string;
};

const EMPTY: Draft = {
  vendorName: "",
  applicationId: "",
  contractStart: "",
  contractEnd: "",
  slaCompliance: "",
  rightToAudit: null,
  dataLocalised: null,
  exitPlan: null,
  bcpTested: null,
  securityCertified: null,
  subcontracting: null,
  nextReviewDate: "",
  findings: "",
  mitigations: "",
};

function toDraft(v: VendorAssessmentRow): Draft {
  return {
    id: v.id,
    vendorName: v.vendorName,
    applicationId: v.applicationId ?? "",
    contractStart: toDateInput(v.contractStart),
    contractEnd: toDateInput(v.contractEnd),
    slaCompliance: v.slaCompliance === null ? "" : String(v.slaCompliance),
    rightToAudit: v.rightToAudit,
    dataLocalised: v.dataLocalised,
    exitPlan: v.exitPlan,
    bcpTested: v.bcpTested,
    securityCertified: v.securityCertified,
    subcontracting: v.subcontracting,
    nextReviewDate: toDateInput(v.nextReviewDate),
    findings: v.findings ?? "",
    mitigations: v.mitigations ?? "",
  };
}

function yesNo(value: boolean | null): string {
  return value === null ? "?" : value ? "yes" : "no";
}

export function VendorRegister({
  assessments,
  applications,
  canManage,
}: {
  assessments: VendorAssessmentRow[];
  applications: ApplicationOption[];
  canManage: boolean;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [saving, setSaving] = React.useState(false);
  const closePanel = React.useCallback(() => setDraft(null), []);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  async function save() {
    if (!draft) return;
    const sla = draft.slaCompliance.trim();
    if (sla !== "" && !Number.isFinite(Number(sla))) {
      status.show("SLA compliance must be a number.", "error");
      return;
    }
    setSaving(true);
    const result = await saveVendorAssessment({
      ...draft,
      applicationId: draft.applicationId || null,
      slaCompliance: sla === "" ? null : Number(sla),
    });
    setSaving(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(
      `Saved. Rated ${result.data.riskRating.toLowerCase()} (${result.data.riskScore}).`,
    );
    setDraft(null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className={`text-[13px] ${MUTED}`}>
          Outsourcing risk per vendor arrangement. The rating is worked out from
          contract clauses, data location, exit and BCP readiness, SLA
          performance and contract term; unknown factors count half.
        </p>
        {canManage && (
          <button
            type="button"
            className={PRIMARY_BUTTON}
            onClick={() => setDraft({ ...EMPTY })}
          >
            Assess vendor
          </button>
        )}
      </div>

      {assessments.length === 0 ? (
        <p
          className={`border-t border-[color:hsl(var(--foreground))] py-4 text-[13px] ${MUTED}`}
        >
          No vendor assessments recorded.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className={TABLE_HEAD}>
                <th scope="col" className={HEADER_CELL}>
                  Vendor
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Contract
                </th>
                <th scope="col" className={`${HEADER_CELL} text-right`}>
                  SLA
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Audit · data · exit · BCP
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Next review
                </th>
                <th scope="col" className={`${HEADER_CELL} text-right`}>
                  Risk
                </th>
                {canManage && (
                  <th scope="col" className={HEADER_CELL}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {assessments.map((v) => (
                <tr key={v.id} className={ROW}>
                  <td className={CELL}>
                    <div className="text-[14px]">{v.vendorName}</div>
                    <div className={`text-[12.5px] ${MUTED}`}>
                      {v.applicationName ?? "No application linked"}
                    </div>
                  </td>
                  <td className={CELL}>
                    {formatDay(v.contractStart)} to {formatDay(v.contractEnd)}
                  </td>
                  <td className={`${CELL} text-right`}>
                    {v.slaCompliance === null ? "—" : `${v.slaCompliance}%`}
                  </td>
                  <td className={`${CELL} ${MUTED}`}>
                    {yesNo(v.rightToAudit)} · {yesNo(v.dataLocalised)} ·{" "}
                    {yesNo(v.exitPlan)} · {yesNo(v.bcpTested)}
                  </td>
                  <td className={CELL}>{formatDay(v.nextReviewDate)}</td>
                  <td className={`${CELL} text-right`}>
                    <div className="text-[16px]">{v.riskScore ?? "—"}</div>
                    {v.riskRating && <Tag value={v.riskRating} />}
                  </td>
                  {canManage && (
                    <td className={CELL}>
                      <button
                        type="button"
                        className={LINK_BUTTON}
                        onClick={() => setDraft(toDraft(v))}
                      >
                        Reassess
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {draft && (
        <SidePanel
          label={draft.id ? `Reassess ${draft.vendorName}` : "Assess vendor"}
          onClose={closePanel}
        >
          <label htmlFor="v-name" className={FIELD_LABEL}>
            Vendor
            <input
              id="v-name"
              className={FIELD_INPUT}
              value={draft.vendorName}
              onChange={(e) => set("vendorName", e.target.value)}
            />
          </label>
          <label htmlFor="v-app" className={FIELD_LABEL}>
            Application supported
            <select
              id="v-app"
              className={FIELD_INPUT}
              value={draft.applicationId}
              onChange={(e) => set("applicationId", e.target.value)}
            >
              <option value="">None</option>
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.appName}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="v-start" className={FIELD_LABEL}>
              Contract start
              <input
                id="v-start"
                type="date"
                className={FIELD_INPUT}
                value={draft.contractStart}
                onChange={(e) => set("contractStart", e.target.value)}
              />
            </label>
            <label htmlFor="v-end" className={FIELD_LABEL}>
              Contract end
              <input
                id="v-end"
                type="date"
                className={FIELD_INPUT}
                value={draft.contractEnd}
                onChange={(e) => set("contractEnd", e.target.value)}
              />
            </label>
          </div>
          <label htmlFor="v-sla" className={FIELD_LABEL}>
            SLA compliance, last period (%)
            <input
              id="v-sla"
              inputMode="decimal"
              className={FIELD_INPUT}
              value={draft.slaCompliance}
              onChange={(e) => set("slaCompliance", e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-x-3">
            <TriStateSelect
              id="v-audit"
              label="Right-to-audit clause"
              value={draft.rightToAudit}
              onChange={(v) => set("rightToAudit", v)}
            />
            <TriStateSelect
              id="v-data"
              label="Data stored in India"
              value={draft.dataLocalised}
              onChange={(v) => set("dataLocalised", v)}
            />
            <TriStateSelect
              id="v-exit"
              label="Exit plan in place"
              value={draft.exitPlan}
              onChange={(v) => set("exitPlan", v)}
            />
            <TriStateSelect
              id="v-bcp"
              label="Vendor BCP tested"
              value={draft.bcpTested}
              onChange={(v) => set("bcpTested", v)}
            />
            <TriStateSelect
              id="v-cert"
              label="Security certified"
              value={draft.securityCertified}
              onChange={(v) => set("securityCertified", v)}
            />
            <TriStateSelect
              id="v-sub"
              label="Subcontracts the service"
              value={draft.subcontracting}
              onChange={(v) => set("subcontracting", v)}
            />
          </div>
          <label htmlFor="v-review" className={FIELD_LABEL}>
            Next review
            <input
              id="v-review"
              type="date"
              className={FIELD_INPUT}
              value={draft.nextReviewDate}
              onChange={(e) => set("nextReviewDate", e.target.value)}
            />
          </label>
          <label htmlFor="v-findings" className={FIELD_LABEL}>
            Findings
            <textarea
              id="v-findings"
              rows={3}
              className={FIELD_INPUT}
              value={draft.findings}
              onChange={(e) => set("findings", e.target.value)}
            />
          </label>
          <label htmlFor="v-mitigations" className={FIELD_LABEL}>
            Mitigations
            <textarea
              id="v-mitigations"
              rows={3}
              className={FIELD_INPUT}
              value={draft.mitigations}
              onChange={(e) => set("mitigations", e.target.value)}
            />
          </label>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={saving || draft.vendorName.trim().length < 2}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save"}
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
