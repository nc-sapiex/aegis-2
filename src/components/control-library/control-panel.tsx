"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { saveControl } from "@/actions/control-library/controls";
import type { ControlFormOptions } from "@/data-access/control-library";
import { CONTROL_FREQUENCIES, CONTROL_TYPES } from "@/lib/work-program-engine";
import {
  FIELD_INPUT,
  FIELD_LABEL,
  PRIMARY_BUTTON,
  SidePanel,
  humanize,
  type StatusTone,
} from "./ui";

export interface ControlFormValues {
  controlId?: string;
  controlCode: string;
  processArea: string;
  controlObjective: string;
  description: string;
  controlType: (typeof CONTROL_TYPES)[number];
  frequency: (typeof CONTROL_FREQUENCIES)[number];
  owner: string;
  isKeyControl: boolean;
  riskRegisterId: string;
  auditAreaId: string;
  branchTypes: string[];
}

export const EMPTY_CONTROL: ControlFormValues = {
  controlCode: "",
  processArea: "",
  controlObjective: "",
  description: "",
  controlType: "PREVENTIVE",
  frequency: "DAILY",
  owner: "",
  isKeyControl: false,
  riskRegisterId: "",
  auditAreaId: "",
  branchTypes: [],
};

export function ControlPanel({
  initial,
  options,
  onClose,
  onStatus,
}: {
  initial: ControlFormValues;
  options: ControlFormOptions;
  onClose: () => void;
  onStatus: (text: string, tone?: StatusTone) => void;
}) {
  const router = useRouter();
  const [values, setValues] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function set<K extends keyof ControlFormValues>(
    key: K,
    value: ControlFormValues[K],
  ) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const result = await saveControl({
      ...values,
      owner: values.owner || null,
      riskRegisterId: values.riskRegisterId || null,
      auditAreaId: values.auditAreaId || null,
    });
    setSaving(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    onStatus(`Saved ${result.data.controlCode}.`);
    router.refresh();
    onClose();
  }

  const areaListId = React.useId();

  return (
    <SidePanel
      label={initial.controlId ? `Edit ${initial.controlCode}` : "New control"}
      onClose={onClose}
    >
      <form onSubmit={save}>
        <label className={FIELD_LABEL}>
          Control code
          <input
            required
            maxLength={20}
            value={values.controlCode}
            onChange={(e) => set("controlCode", e.target.value)}
            placeholder="CASH-CTL-012"
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Process area
          <input
            required
            list={areaListId}
            maxLength={50}
            value={values.processArea}
            onChange={(e) => set("processArea", e.target.value)}
            placeholder="CASH_OPS"
            className={FIELD_INPUT}
          />
          <datalist id={areaListId}>
            {options.processAreas.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </label>
        <label className={FIELD_LABEL}>
          Control objective
          <textarea
            required
            rows={2}
            value={values.controlObjective}
            onChange={(e) => set("controlObjective", e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          How the control operates
          <textarea
            required
            rows={3}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={FIELD_LABEL}>
            Type
            <select
              value={values.controlType}
              onChange={(e) =>
                set(
                  "controlType",
                  e.target.value as ControlFormValues["controlType"],
                )
              }
              className={FIELD_INPUT}
            >
              {CONTROL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </select>
          </label>
          <label className={FIELD_LABEL}>
            Frequency
            <select
              value={values.frequency}
              onChange={(e) =>
                set(
                  "frequency",
                  e.target.value as ControlFormValues["frequency"],
                )
              }
              className={FIELD_INPUT}
            >
              {CONTROL_FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {f === "TRANSACTION" ? "Per transaction" : humanize(f)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={FIELD_LABEL}>
          Control owner (role or position)
          <input
            maxLength={100}
            value={values.owner}
            onChange={(e) => set("owner", e.target.value)}
            placeholder="Branch Manager"
            className={FIELD_INPUT}
          />
        </label>
        <label className="mt-3 flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={values.isKeyControl}
            onChange={(e) => set("isKeyControl", e.target.checked)}
            className="accent-[color:hsl(var(--primary))]"
          />
          Key control — always included in work programs
        </label>
        <label className={FIELD_LABEL}>
          Linked risk
          <select
            value={values.riskRegisterId}
            onChange={(e) => set("riskRegisterId", e.target.value)}
            className={FIELD_INPUT}
          >
            <option value="">None</option>
            {options.risks.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label.length > 90 ? `${r.label.slice(0, 90)}…` : r.label}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Audit area
          <select
            value={values.auditAreaId}
            onChange={(e) => set("auditAreaId", e.target.value)}
            className={FIELD_INPUT}
          >
            <option value="">Any audit area</option>
            {options.auditAreas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        {options.branchTypes.length > 0 && (
          <fieldset className="mt-3">
            <legend className="text-[13px]">
              Branch types (none ticked = every branch)
            </legend>
            {options.branchTypes.map((t) => (
              <label
                key={t}
                className="mt-1 flex items-center gap-2 text-[13px]"
              >
                <input
                  type="checkbox"
                  checked={values.branchTypes.includes(t)}
                  onChange={(e) =>
                    set(
                      "branchTypes",
                      e.target.checked
                        ? [...values.branchTypes, t]
                        : values.branchTypes.filter((x) => x !== t),
                    )
                  }
                  className="accent-[color:hsl(var(--primary))]"
                />
                {t}
              </label>
            ))}
          </fieldset>
        )}

        {error && (
          <p
            role="alert"
            className="mt-3 text-[13px] text-[color:hsl(var(--destructive))]"
          >
            {error}
          </p>
        )}
        <div className="mt-4">
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {saving ? "Saving…" : "Save control"}
          </button>
        </div>
      </form>
    </SidePanel>
  );
}
