"use client";

import * as React from "react";
import { saveCommittee } from "@/actions/governance/committees";
import {
  COMMITTEE_TYPES,
  COMMITTEE_TYPE_LABELS,
  MEETING_FREQUENCY_OPTIONS,
} from "@/actions/governance/schemas";
import { humanize } from "@/lib/governance-agenda";
import { useGovernanceAction } from "./use-status-line";
import { g } from "./styles";

export interface CommitteeFormValues {
  id?: string;
  name: string;
  committeeType: (typeof COMMITTEE_TYPES)[number];
  description: string;
  quorum: number | null;
  meetingFrequency: (typeof MEETING_FREQUENCY_OPTIONS)[number] | null;
  minMeetingsPerYear: number | null;
  compositionRequirements: string;
  isActive: boolean;
}

const EMPTY: CommitteeFormValues = {
  name: "",
  committeeType: "ACB",
  description: "",
  quorum: null,
  meetingFrequency: "QUARTERLY",
  minMeetingsPerYear: null,
  compositionRequirements: "",
  isActive: true,
};

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Create or edit a committee's registry metadata. */
export function CommitteeForm({ initial }: { initial?: CommitteeFormValues }) {
  const [v, setV] = React.useState<CommitteeFormValues>(initial ?? EMPTY);
  const { run, pending, statusNode } = useGovernanceAction();
  const set = <K extends keyof CommitteeFormValues>(
    k: K,
    value: CommitteeFormValues[K],
  ) => setV((prev) => ({ ...prev, [k]: value }));

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveCommittee(v),
          v.id ? "Committee saved." : "Committee added.",
          () => {
            if (!v.id) setV(EMPTY);
          },
        );
      }}
    >
      <label className={g.label}>
        Name
        <input
          className={g.input}
          required
          value={v.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </label>
      <label className={g.label}>
        Kind
        <select
          className={g.input}
          value={v.committeeType}
          onChange={(e) =>
            set(
              "committeeType",
              e.target.value as CommitteeFormValues["committeeType"],
            )
          }
        >
          {COMMITTEE_TYPES.map((t) => (
            <option key={t} value={t}>
              {COMMITTEE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Meeting frequency
        <select
          className={g.input}
          value={v.meetingFrequency ?? ""}
          onChange={(e) =>
            set(
              "meetingFrequency",
              (e.target.value ||
                null) as CommitteeFormValues["meetingFrequency"],
            )
          }
        >
          <option value="">Not set</option>
          {MEETING_FREQUENCY_OPTIONS.map((f) => (
            <option key={f} value={f}>
              {humanize(f)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={g.label}>
          Quorum
          <input
            className={g.input}
            type="number"
            min={1}
            value={v.quorum ?? ""}
            onChange={(e) => set("quorum", num(e.target.value))}
          />
        </label>
        <label className={g.label}>
          Meetings a year (minimum)
          <input
            className={g.input}
            type="number"
            min={0}
            value={v.minMeetingsPerYear ?? ""}
            onChange={(e) => set("minMeetingsPerYear", num(e.target.value))}
          />
        </label>
      </div>
      <label className={`${g.label} sm:col-span-2`}>
        Composition requirements
        <textarea
          className={g.input}
          rows={2}
          value={v.compositionRequirements}
          placeholder="At least one member with CA or finance expertise; chair is a non-executive director"
          onChange={(e) => set("compositionRequirements", e.target.value)}
        />
      </label>
      <label className={`${g.label} sm:col-span-2`}>
        Description
        <textarea
          className={g.input}
          rows={2}
          value={v.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </label>
      <div className="flex items-center gap-4 sm:col-span-2">
        {v.id && (
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={v.isActive}
              onChange={(e) => set("isActive", e.target.checked)}
            />
            Active
          </label>
        )}
        <button type="submit" className={g.primary} disabled={pending}>
          {pending ? "Saving…" : v.id ? "Save committee" : "Add committee"}
        </button>
      </div>
      {statusNode}
    </form>
  );
}
