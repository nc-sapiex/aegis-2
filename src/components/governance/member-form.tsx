"use client";

import * as React from "react";
import {
  removeCommitteeMember,
  saveCommitteeMember,
} from "@/actions/governance/committees";
import { MEMBER_ROLES } from "@/actions/governance/schemas";
import { humanize } from "@/lib/governance-agenda";
import { useGovernanceAction } from "./use-status-line";
import { g } from "./styles";

/** Appoint a member or change an existing member's role. */
export function MemberForm({
  committeeId,
  users,
}: {
  committeeId: string;
  users: { id: string; name: string }[];
}) {
  const [userId, setUserId] = React.useState("");
  const [role, setRole] =
    React.useState<(typeof MEMBER_ROLES)[number]>("MEMBER");
  const [appointedDate, setAppointedDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [finance, setFinance] = React.useState(false);
  const { run, pending, statusNode } = useGovernanceAction();

  return (
    <form
      className="grid gap-3 sm:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveCommitteeMember({
              committeeId,
              userId,
              role,
              appointedDate: appointedDate || null,
              qualificationNotes: notes,
              isFinanceExpert: finance,
            }),
          "Member saved.",
          () => {
            setUserId("");
            setNotes("");
            setFinance(false);
          },
        );
      }}
    >
      <label className={g.label}>
        Person
        <select
          className={g.input}
          required
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
        >
          <option value="">Choose…</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Role
        <select
          className={g.input}
          value={role}
          onChange={(e) =>
            setRole(e.target.value as (typeof MEMBER_ROLES)[number])
          }
        >
          {MEMBER_ROLES.map((r) => (
            <option key={r} value={r}>
              {humanize(r)}
            </option>
          ))}
        </select>
      </label>
      <label className={g.label}>
        Appointed on
        <input
          className={g.input}
          type="date"
          value={appointedDate}
          onChange={(e) => setAppointedDate(e.target.value)}
        />
      </label>
      <label className={g.label}>
        Qualification notes
        <input
          className={g.input}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <div className="flex flex-col justify-end gap-2">
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={finance}
            onChange={(e) => setFinance(e.target.checked)}
          />
          CA / finance expert
        </label>
        <button type="submit" className={g.primary} disabled={pending}>
          Save member
        </button>
      </div>
      {statusNode}
    </form>
  );
}

export function RemoveMemberButton({
  committeeId,
  userId,
  name,
}: {
  committeeId: string;
  userId: string;
  name: string;
}) {
  const { run, pending, statusNode } = useGovernanceAction();
  return (
    <>
      <button
        type="button"
        className={g.link}
        disabled={pending}
        aria-label={`Remove ${name}`}
        onClick={() => {
          if (!window.confirm(`Remove ${name} from this committee?`)) return;
          run(
            () => removeCommitteeMember({ committeeId, userId }),
            "Member removed.",
          );
        }}
      >
        Remove
      </button>
      {statusNode}
    </>
  );
}
