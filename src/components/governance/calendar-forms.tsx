"use client";

import * as React from "react";
import {
  recordReviewCompletion,
  saveReviewItem,
  seedDefaultReviewItems,
} from "@/actions/governance/calendar";
import {
  REVIEW_CATEGORIES,
  REVIEW_FREQUENCY_OPTIONS,
} from "@/actions/governance/schemas";
import { humanize } from "@/lib/governance-agenda";
import { useGovernanceAction } from "./use-status-line";
import { g } from "./styles";

export function SeedDefaultsButton() {
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <>
      <button
        type="button"
        className={g.button}
        disabled={pending}
        onClick={() =>
          run(() => seedDefaultReviewItems(), "RBI's suggested reviews added.")
        }
      >
        Add RBI&apos;s suggested reviews
      </button>
      {statusNode}
    </>
  );
}

/** Record that one period's review was placed before the committee. */
export function CompleteReviewForm({
  reviewItemId,
  periodKey,
  meetings,
  label,
}: {
  reviewItemId: string;
  periodKey: string;
  meetings: { id: string; label: string }[];
  label: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [date, setDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [meetingId, setMeetingId] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const { run, pending, statusNode } = useGovernanceAction();

  if (!open) {
    return (
      <button
        type="button"
        className={g.link}
        aria-label={`Record ${label} as placed`}
        onClick={() => setOpen(true)}
      >
        Record as placed
      </button>
    );
  }
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            recordReviewCompletion({
              reviewItemId,
              periodKey,
              completedAt: date,
              meetingId: meetingId || null,
              notes,
            }),
          "Review recorded.",
          () => setOpen(false),
        );
      }}
    >
      <label className={g.label}>
        Placed on
        <input
          className={g.input}
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Meeting
        <select
          className={g.input}
          value={meetingId}
          onChange={(e) => setMeetingId(e.target.value)}
        >
          <option value="">Not linked</option>
          {meetings.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Notes
        <input
          className={g.input}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <span className="flex gap-3">
        <button type="submit" className={g.primary} disabled={pending}>
          Save
        </button>
        <button type="button" className={g.link} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </span>
      {statusNode}
    </form>
  );
}

export function ReviewItemForm({
  committees,
}: {
  committees: { id: string; name: string }[];
}) {
  const [title, setTitle] = React.useState("");
  const [code, setCode] = React.useState("");
  const [category, setCategory] =
    React.useState<(typeof REVIEW_CATEGORIES)[number]>("OTHER");
  const [frequency, setFrequency] =
    React.useState<(typeof REVIEW_FREQUENCY_OPTIONS)[number]>("QUARTERLY");
  const [offset, setOffset] = React.useState(45);
  const [committeeId, setCommitteeId] = React.useState("");
  const [dataSource, setDataSource] = React.useState("");
  const { run, pending, statusNode } = useGovernanceAction();

  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveReviewItem({
              code,
              title,
              category,
              frequency,
              dueDayOffset: offset,
              committeeId: committeeId || null,
              dataSource,
            }),
          "Review added.",
          () => {
            setTitle("");
            setCode("");
            setDataSource("");
          },
        );
      }}
    >
      <label className={`${g.label} sm:col-span-2`}>
        Review
        <input
          className={g.input}
          required
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setCode(
              e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9]+/g, "_")
                .replace(/^_|_$/g, "")
                .slice(0, 40),
            );
          }}
        />
      </label>
      <label className={g.label}>
        Code
        <input
          className={g.input}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
      </label>
      <label className={g.label}>
        Category
        <select
          className={g.input}
          value={category}
          onChange={(e) =>
            setCategory(e.target.value as (typeof REVIEW_CATEGORIES)[number])
          }
        >
          {REVIEW_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {humanize(c)}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Frequency
        <select
          className={g.input}
          value={frequency}
          onChange={(e) =>
            setFrequency(
              e.target.value as (typeof REVIEW_FREQUENCY_OPTIONS)[number],
            )
          }
        >
          {REVIEW_FREQUENCY_OPTIONS.map((f) => (
            <option key={f} value={f}>
              {humanize(f)}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Due days after period end
        <input
          className={g.input}
          type="number"
          min={0}
          max={180}
          value={offset}
          onChange={(e) => setOffset(Number(e.target.value))}
        />
      </label>
      <label className={g.label}>
        Placed before
        <select
          className={g.input}
          value={committeeId}
          onChange={(e) => setCommitteeId(e.target.value)}
        >
          <option value="">Not set</option>
          {committees.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Data source
        <input
          className={g.input}
          value={dataSource}
          onChange={(e) => setDataSource(e.target.value)}
        />
      </label>
      <div className="sm:col-span-4">
        <button type="submit" className={g.primary} disabled={pending}>
          Add review
        </button>
      </div>
      {statusNode}
    </form>
  );
}
