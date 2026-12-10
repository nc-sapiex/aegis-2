"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { scheduleMeeting } from "@/actions/governance/meetings";
import { useStatusLine } from "./use-status-line";
import { g } from "./styles";

/** Schedule a meeting; agenda items one per line. Opens the meeting after. */
export function ScheduleMeetingForm({ committeeId }: { committeeId: string }) {
  const router = useRouter();
  const { show, node } = useStatusLine();
  const [pending, start] = React.useTransition();
  const [date, setDate] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [agenda, setAgenda] = React.useState("");

  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await scheduleMeeting({
            committeeId,
            meetingDate: date,
            title,
            agendaItems: agenda
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean),
          });
          if (!res.success) return show(res.error, true);
          router.push(`/governance/meetings/${res.data.id}`);
        });
      }}
    >
      <label className={g.label}>
        Date
        <input
          className={g.input}
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <label className={`${g.label} sm:col-span-2`}>
        Title
        <input
          className={g.input}
          value={title}
          placeholder="Quarterly meeting, Q3"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className={`${g.label} sm:col-span-3`}>
        Agenda (one item per line; the ACB agenda builder can fill this)
        <textarea
          className={g.input}
          rows={3}
          value={agenda}
          onChange={(e) => setAgenda(e.target.value)}
        />
      </label>
      <div>
        <button type="submit" className={g.primary} disabled={pending}>
          {pending ? "Scheduling…" : "Schedule meeting"}
        </button>
      </div>
      {node}
    </form>
  );
}
