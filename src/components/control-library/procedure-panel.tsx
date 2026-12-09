"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { saveTestProcedure } from "@/actions/control-library/procedures";
import { SAMPLE_METHODOLOGIES, TEST_TYPES } from "@/lib/work-program-engine";
import {
  FIELD_INPUT,
  FIELD_LABEL,
  PRIMARY_BUTTON,
  SidePanel,
  humanize,
  type StatusTone,
} from "./ui";

export interface ProcedureFormValues {
  procedureId?: string;
  procedureCode: string;
  name: string;
  testType: (typeof TEST_TYPES)[number];
  description: string;
  sampleMethodology: string;
  sampleSize: string;
  sampleGuidance: string;
  expectedEvidence: string;
  passCriteria: string;
}

export const EMPTY_PROCEDURE: ProcedureFormValues = {
  procedureCode: "",
  name: "",
  testType: "OPERATING",
  description: "",
  sampleMethodology: "",
  sampleSize: "",
  sampleGuidance: "",
  expectedEvidence: "",
  passCriteria: "",
};

export function ProcedurePanel({
  controlId,
  controlCode,
  initial,
  onClose,
  onStatus,
}: {
  controlId: string;
  controlCode: string;
  initial: ProcedureFormValues;
  onClose: () => void;
  onStatus: (text: string, tone?: StatusTone) => void;
}) {
  const router = useRouter();
  const [values, setValues] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function set<K extends keyof ProcedureFormValues>(
    key: K,
    value: ProcedureFormValues[K],
  ) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const size = values.sampleSize.trim();
    if (size && !/^\d+$/.test(size)) {
      setError("Sample size must be a whole number.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await saveTestProcedure({
      procedureId: values.procedureId,
      controlId,
      procedureCode: values.procedureCode || null,
      name: values.name,
      testType: values.testType,
      description: values.description,
      sampleMethodology: values.sampleMethodology
        ? (values.sampleMethodology as (typeof SAMPLE_METHODOLOGIES)[number])
        : null,
      sampleSize: size ? Number(size) : null,
      sampleGuidance: values.sampleGuidance || null,
      expectedEvidence: values.expectedEvidence || null,
      passCriteria: values.passCriteria || null,
    });
    setSaving(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    onStatus("Saved test procedure.");
    router.refresh();
    onClose();
  }

  return (
    <SidePanel
      label={
        initial.procedureId
          ? `Edit test for ${controlCode}`
          : `New test for ${controlCode}`
      }
      onClose={onClose}
    >
      <form onSubmit={save}>
        <div className="grid grid-cols-2 gap-3">
          <label className={FIELD_LABEL}>
            Procedure code
            <input
              maxLength={30}
              value={values.procedureCode}
              onChange={(e) => set("procedureCode", e.target.value)}
              className={FIELD_INPUT}
            />
          </label>
          <label className={FIELD_LABEL}>
            Tests
            <select
              value={values.testType}
              onChange={(e) =>
                set(
                  "testType",
                  e.target.value as ProcedureFormValues["testType"],
                )
              }
              className={FIELD_INPUT}
            >
              {TEST_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === "DESIGN"
                    ? "Design effectiveness"
                    : "Operating effectiveness"}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={FIELD_LABEL}>
          Name
          <input
            required
            maxLength={200}
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Test steps
          <textarea
            required
            rows={5}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder={"1. Obtain the cash register for the period.\n2. …"}
            className={FIELD_INPUT}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={FIELD_LABEL}>
            Sample method
            <select
              value={values.sampleMethodology}
              onChange={(e) => set("sampleMethodology", e.target.value)}
              className={FIELD_INPUT}
            >
              <option value="">Not set</option>
              {SAMPLE_METHODOLOGIES.map((m) => (
                <option key={m} value={m}>
                  {humanize(m)}
                </option>
              ))}
            </select>
          </label>
          <label className={FIELD_LABEL}>
            Suggested sample size
            <input
              inputMode="numeric"
              value={values.sampleSize}
              onChange={(e) => set("sampleSize", e.target.value)}
              className={`${FIELD_INPUT} tabular-nums`}
            />
          </label>
        </div>
        <label className={FIELD_LABEL}>
          Sample size guidance
          <textarea
            rows={2}
            value={values.sampleGuidance}
            onChange={(e) => set("sampleGuidance", e.target.value)}
            placeholder="Daily control: 25 days per year; weekly: 10 weeks…"
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Expected evidence
          <textarea
            rows={2}
            value={values.expectedEvidence}
            onChange={(e) => set("expectedEvidence", e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Pass criteria
          <textarea
            rows={2}
            value={values.passCriteria}
            onChange={(e) => set("passCriteria", e.target.value)}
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
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {saving ? "Saving…" : "Save test procedure"}
          </button>
        </div>
      </form>
    </SidePanel>
  );
}
