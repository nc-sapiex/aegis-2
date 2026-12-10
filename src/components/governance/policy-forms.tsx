"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  createPolicy,
  recordPolicyReview,
  updatePolicy,
  uploadPolicyVersion,
} from "@/actions/governance/policies";
import { POLICY_CATEGORIES } from "@/actions/governance/schemas";
import { formatDay, humanize } from "@/lib/governance-agenda";
import { versionInEffectOn } from "@/lib/governance-calendar-engine";
import { useGovernanceAction, useStatusLine } from "./use-status-line";
import { g } from "./styles";

type Person = { id: string; name: string };
type Category = (typeof POLICY_CATEGORIES)[number];

export function CreatePolicyForm({ people }: { people: Person[] }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, start] = React.useTransition();
  const [name, setName] = React.useState("");
  const [category, setCategory] = React.useState<Category>("CREDIT");
  const [ownerId, setOwnerId] = React.useState("");
  const [months, setMonths] = React.useState(12);

  return (
    <form
      className="grid gap-3 sm:grid-cols-4 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await createPolicy({
            name,
            category,
            ownerId: ownerId || null,
            reviewFrequencyMonths: months,
          });
          if (!res.success) return show(res.error, true);
          router.push(`/governance/policies/${res.data.id}`);
        });
      }}
    >
      <label className={g.label}>
        Policy
        <input
          className={g.input}
          required
          placeholder="Credit Policy"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Category
        <select
          className={g.input}
          value={category}
          onChange={(e) => setCategory(e.target.value as Category)}
        >
          {POLICY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {humanize(c)}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Owner (department head)
        <select
          className={g.input}
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
        >
          <option value="">Not assigned</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Review every (months)
        <input
          className={g.input}
          type="number"
          min={1}
          max={60}
          value={months}
          onChange={(e) => setMonths(Number(e.target.value))}
        />
      </label>
      <div className="sm:col-span-4">
        <button type="submit" className={g.primary} disabled={pending}>
          {pending ? "Adding…" : "Add policy"}
        </button>
      </div>
      {node}
    </form>
  );
}

export function PolicyVersionForm({
  policyId,
  suggestedVersion,
}: {
  policyId: string;
  suggestedVersion: string;
}) {
  const form = React.useRef<HTMLFormElement>(null);
  const { run, pending, statusNode } = useGovernanceAction();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form
      ref={form}
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("policyId", policyId);
        run(
          () => uploadPolicyVersion(fd),
          "New version recorded.",
          () => form.current?.reset(),
        );
      }}
    >
      <label className={g.label}>
        Version
        <input
          className={g.input}
          name="version"
          required
          defaultValue={suggestedVersion}
        />
      </label>
      <label className={g.label}>
        Approved by Board / ACB on
        <input
          className={g.input}
          name="approvalDate"
          type="date"
          required
          defaultValue={today}
        />
      </label>
      <label className={g.label}>
        In force from
        <input
          className={g.input}
          name="effectiveFrom"
          type="date"
          required
          defaultValue={today}
        />
      </label>
      <label className={g.label}>
        Board minutes reference
        <input
          className={g.input}
          name="boardMinutesRef"
          placeholder="BM/2026/07 item 4"
        />
      </label>
      <label className={`${g.label} sm:col-span-2`}>
        What changed
        <input className={g.input} name="changeSummary" />
      </label>
      <label className={`${g.label} sm:col-span-2`}>
        Policy document (PDF or DOCX, under 4 MB)
        <input
          className={g.input}
          name="file"
          type="file"
          accept=".pdf,.docx"
        />
      </label>
      <div className="sm:col-span-4">
        <button type="submit" className={g.primary} disabled={pending}>
          {pending ? "Uploading…" : "Record new version"}
        </button>
      </div>
      {statusNode}
    </form>
  );
}

export function PolicyReviewForm({ policyId }: { policyId: string }) {
  const [date, setDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [ref, setRef] = React.useState("");
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-3 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            recordPolicyReview({
              policyId,
              reviewedOn: date,
              boardMinutesRef: ref,
            }),
          "Review recorded; next review date rolled on.",
        );
      }}
    >
      <label className={g.label}>
        Reviewed on (no change to the text)
        <input
          className={g.input}
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Board minutes reference
        <input
          className={g.input}
          value={ref}
          onChange={(e) => setRef(e.target.value)}
        />
      </label>
      <div>
        <button type="submit" className={g.button} disabled={pending}>
          Record review
        </button>
      </div>
      {statusNode}
    </form>
  );
}

export function PolicyDetailsForm({
  policyId,
  people,
  initial,
}: {
  policyId: string;
  people: Person[];
  initial: {
    ownerId: string | null;
    category: Category;
    reviewFrequencyMonths: number;
    reviewDueDate: string | null;
    summary: string;
  };
}) {
  const [v, setV] = React.useState(initial);
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updatePolicy({ policyId, ...v }), "Policy saved.");
      }}
    >
      <label className={g.label}>
        Owner
        <select
          className={g.input}
          value={v.ownerId ?? ""}
          onChange={(e) => setV({ ...v, ownerId: e.target.value || null })}
        >
          <option value="">Not assigned</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Category
        <select
          className={g.input}
          value={v.category}
          onChange={(e) => setV({ ...v, category: e.target.value as Category })}
        >
          {POLICY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {humanize(c)}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Review every (months)
        <input
          className={g.input}
          type="number"
          min={1}
          max={60}
          value={v.reviewFrequencyMonths}
          onChange={(e) =>
            setV({ ...v, reviewFrequencyMonths: Number(e.target.value) })
          }
        />
      </label>
      <label className={g.label}>
        Next review (override)
        <input
          className={g.input}
          type="date"
          value={v.reviewDueDate ?? ""}
          onChange={(e) =>
            setV({ ...v, reviewDueDate: e.target.value || null })
          }
        />
      </label>
      <label className={`${g.label} sm:col-span-4`}>
        Summary
        <textarea
          className={g.input}
          rows={2}
          value={v.summary}
          onChange={(e) => setV({ ...v, summary: e.target.value })}
        />
      </label>
      <div>
        <button type="submit" className={g.button} disabled={pending}>
          Save details
        </button>
      </div>
      {statusNode}
    </form>
  );
}

/** Which version was in force on a date — for auditors checking an audit period. */
export function VersionLookup({
  versions,
}: {
  versions: {
    version: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  }[];
}) {
  const [date, setDate] = React.useState("");
  const parsed = versions.map((v) => ({
    version: v.version,
    effectiveFrom: new Date(v.effectiveFrom),
    effectiveTo: v.effectiveTo ? new Date(v.effectiveTo) : null,
  }));
  const hit = date
    ? versionInEffectOn(parsed, new Date(`${date}T00:00:00.000Z`))
    : null;
  return (
    <div className="flex flex-wrap items-end gap-3 text-[13px]">
      <label className={g.label}>
        Version in force on
        <input
          className={g.input}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {date && (
        <p aria-live="polite" className="pb-1.5">
          {hit
            ? `Version ${hit.version}, in force from ${formatDay(hit.effectiveFrom)}${
                hit.effectiveTo ? ` to ${formatDay(hit.effectiveTo)}` : ""
              }.`
            : "No approved version was in force on that date."}
        </p>
      )}
    </div>
  );
}
