"use client";

import * as React from "react";
import {
  addActionItem,
  addDecision,
  attachAgendaPack,
  recordMinutes,
  updateActionItem,
  uploadMeetingMinutes,
} from "@/actions/governance/meetings";
import { MEETING_STATUSES } from "@/actions/governance/schemas";
import { humanize } from "@/lib/governance-agenda";
import { useGovernanceAction } from "./use-status-line";
import { g } from "./styles";

type Person = { id: string; name: string };

/** Attendance, outcome, agenda and minutes text for one meeting. */
export function MinutesForm({
  meetingId,
  members,
  initial,
}: {
  meetingId: string;
  members: Person[];
  initial: {
    status: (typeof MEETING_STATUSES)[number];
    attendees: string[];
    minutesText: string;
    agendaItems: string[];
  };
}) {
  const [status, setStatus] = React.useState(initial.status);
  const [attendees, setAttendees] = React.useState(new Set(initial.attendees));
  const [minutes, setMinutes] = React.useState(initial.minutesText);
  const [agenda, setAgenda] = React.useState(initial.agendaItems.join("\n"));
  const { run, pending, statusNode } = useGovernanceAction();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            recordMinutes({
              meetingId,
              status,
              attendees: [...attendees],
              minutesText: minutes,
              agendaItems: agenda
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean),
            }),
          "Minutes saved.",
        );
      }}
    >
      <fieldset>
        <legend className={g.label}>Present</legend>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          {members.map((m) => (
            <label key={m.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={attendees.has(m.id)}
                onChange={(e) => {
                  const next = new Set(attendees);
                  if (e.target.checked) next.add(m.id);
                  else next.delete(m.id);
                  setAttendees(next);
                }}
              />
              {m.name}
            </label>
          ))}
          {members.length === 0 && (
            <span className={g.muted}>Add members to the committee first.</span>
          )}
        </div>
      </fieldset>
      <label className={g.label}>
        Outcome
        <select
          className={`${g.input} max-w-xs`}
          value={status}
          onChange={(e) =>
            setStatus(e.target.value as (typeof MEETING_STATUSES)[number])
          }
        >
          {MEETING_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Agenda (one item per line)
        <textarea
          className={g.input}
          rows={5}
          value={agenda}
          onChange={(e) => setAgenda(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Minutes
        <textarea
          className={`${g.input} text-[16px]`}
          rows={8}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
        />
      </label>
      <button type="submit" className={g.primary} disabled={pending}>
        {pending ? "Saving…" : "Save minutes"}
      </button>
      {statusNode}
    </form>
  );
}

export function DecisionForm({ meetingId }: { meetingId: string }) {
  const [text, setText] = React.useState("");
  const [ref, setRef] = React.useState("");
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-[6rem_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addDecision({ meetingId, agendaRef: ref, text }),
          "Decision recorded.",
          () => {
            setText("");
            setRef("");
          },
        );
      }}
    >
      <label className={g.label}>
        Agenda item
        <input
          className={g.input}
          value={ref}
          onChange={(e) => setRef(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Decision
        <input
          className={g.input}
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button type="submit" className={g.primary} disabled={pending}>
        Record decision
      </button>
      {statusNode}
    </form>
  );
}

export function ActionItemForm({
  meetingId,
  people,
  decisions,
}: {
  meetingId: string;
  people: Person[];
  decisions: { id: string; sequence: number }[];
}) {
  const [description, setDescription] = React.useState("");
  const [ownerId, setOwnerId] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [decisionId, setDecisionId] = React.useState("");
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-5 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            addActionItem({
              meetingId,
              description,
              ownerId: ownerId || null,
              dueDate: dueDate || null,
              decisionId: decisionId || null,
            }),
          "Action added.",
          () => {
            setDescription("");
            setDueDate("");
          },
        );
      }}
    >
      <label className={`${g.label} sm:col-span-2`}>
        Action
        <input
          className={g.input}
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Owner
        <select
          className={g.input}
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
        >
          <option value="">Unassigned</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Due
        <input
          className={g.input}
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Arising from
        <select
          className={g.input}
          value={decisionId}
          onChange={(e) => setDecisionId(e.target.value)}
        >
          <option value="">—</option>
          {decisions.map((d) => (
            <option key={d.id} value={d.id}>
              Decision {d.sequence}
            </option>
          ))}
        </select>
      </label>
      <div className="sm:col-span-5">
        <button type="submit" className={g.primary} disabled={pending}>
          Add action
        </button>
      </div>
      {statusNode}
    </form>
  );
}

export function ActionItemControls({
  actionItemId,
  status,
}: {
  actionItemId: string;
  status: string;
}) {
  const { run, pending, statusNode } = useGovernanceAction();
  const set = (next: "OPEN" | "DONE" | "DROPPED", text: string) =>
    run(() => updateActionItem({ actionItemId, status: next }), text);
  return (
    <span className="flex gap-3 text-[13px]">
      {status === "OPEN" ? (
        <>
          <button
            type="button"
            className={g.link}
            disabled={pending}
            onClick={() => set("DONE", "Marked done.")}
          >
            Mark done
          </button>
          <button
            type="button"
            className={g.link}
            disabled={pending}
            onClick={() => set("DROPPED", "Dropped.")}
          >
            Drop
          </button>
        </>
      ) : (
        <button
          type="button"
          className={g.link}
          disabled={pending}
          onClick={() => set("OPEN", "Reopened.")}
        >
          Reopen
        </button>
      )}
      {statusNode}
    </span>
  );
}

export function MinutesUpload({ meetingId }: { meetingId: string }) {
  const input = React.useRef<HTMLInputElement>(null);
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".pdf,.docx,.jpg,.jpeg,.png"
        className="hidden"
        aria-label="Signed minutes file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const fd = new FormData();
          fd.set("meetingId", meetingId);
          fd.set("file", file);
          run(() => uploadMeetingMinutes(fd), "Minutes file uploaded.");
        }}
      />
      <button
        type="button"
        className={g.button}
        disabled={pending}
        onClick={() => input.current?.click()}
      >
        {pending ? "Uploading…" : "Upload signed minutes"}
      </button>
      {statusNode}
    </>
  );
}

export function AttachPackButton({
  meetingId,
  hasPack,
}: {
  meetingId: string;
  hasPack: boolean;
}) {
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <>
      <button
        type="button"
        className={g.primary}
        disabled={pending}
        onClick={() => {
          if (
            hasPack &&
            !window.confirm(
              "Replace the attached pack with one built from today's data?",
            )
          )
            return;
          run(() => attachAgendaPack({ meetingId }), "Agenda pack attached.");
        }}
      >
        {pending
          ? "Building pack…"
          : hasPack
            ? "Rebuild agenda pack"
            : "Build and attach agenda pack"}
      </button>
      {statusNode}
    </>
  );
}
