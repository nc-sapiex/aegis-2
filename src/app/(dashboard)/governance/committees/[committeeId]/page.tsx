import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAnyPermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getCommittee, listGovernanceUsers } from "@/data-access/governance";
import {
  compositionFlags,
  meetingCadence,
  type MeetingFrequency,
} from "@/lib/governance-calendar-engine";
import { formatDay, humanize } from "@/lib/governance-agenda";
import { COMMITTEE_TYPE_LABELS } from "@/actions/governance/schemas";
import { GovernancePageHeader } from "@/components/governance/page-header";
import {
  CommitteeForm,
  type CommitteeFormValues,
} from "@/components/governance/committee-form";
import {
  MemberForm,
  RemoveMemberButton,
} from "@/components/governance/member-form";
import { ScheduleMeetingForm } from "@/components/governance/schedule-meeting-form";
import { StateWord } from "@/components/governance/state-word";
import { g } from "@/components/governance/styles";

export const dynamic = "force-dynamic";

const MEETING_TONE = {
  SCHEDULED: "primary",
  COMPLETED: "success",
  CANCELLED: "muted",
} as const;

export default async function CommitteePage({
  params,
}: {
  params: Promise<{ committeeId: string }>;
}) {
  const session = await requireAnyPermission([
    "committee:read",
    "committee:manage",
  ]);
  await requireFeature(MODULE_FLAGS.governance);
  const { committeeId } = await params;
  const committee = await getCommittee(session, committeeId);
  if (!committee) notFound();
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "committee:manage");
  const users = canManage ? await listGovernanceUsers(session) : [];

  const held = committee.meetings
    .filter((m) => m.status === "COMPLETED")
    .map((m) => m.meetingDate);
  const cadence = meetingCadence(
    committee.meetingFrequency as MeetingFrequency | null,
    committee.minMeetingsPerYear,
    held,
    new Date(),
  );
  const flags = compositionFlags(
    committee.committeeType,
    committee.members,
    committee.quorum,
  );
  const formValues: CommitteeFormValues = {
    id: committee.id,
    name: committee.name,
    committeeType:
      committee.committeeType as CommitteeFormValues["committeeType"],
    description: committee.description ?? "",
    quorum: committee.quorum,
    meetingFrequency:
      committee.meetingFrequency as CommitteeFormValues["meetingFrequency"],
    minMeetingsPerYear: committee.minMeetingsPerYear,
    compositionRequirements: committee.compositionRequirements ?? "",
    isActive: committee.isActive,
  };

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title={committee.name}
        lede={`${
          COMMITTEE_TYPE_LABELS[
            committee.committeeType as keyof typeof COMMITTEE_TYPE_LABELS
          ] ?? humanize(committee.committeeType)
        } · quorum ${committee.quorum ?? "not set"} · ${
          committee.meetingFrequency
            ? humanize(committee.meetingFrequency)
            : "frequency not set"
        } · ${cadence.held} meetings held this FY${
          cadence.required ? ` of ${cadence.required} required` : ""
        }`}
      />

      {(flags.length > 0 || cadence.shortfall > 0) && (
        <ul className="space-y-1">
          {flags.map((f) => (
            <li key={f}>
              <StateWord tone="warning">{f}</StateWord>
            </li>
          ))}
          {cadence.shortfall > 0 && (
            <li>
              <StateWord tone="destructive">
                {cadence.shortfall} meetings behind the required cadence
              </StateWord>
            </li>
          )}
        </ul>
      )}
      {committee.compositionRequirements && (
        <p className="text-[13px]">
          <span className={g.muted}>Composition rules: </span>
          {committee.compositionRequirements}
        </p>
      )}

      <section className="space-y-3" aria-labelledby="members">
        <h2 id="members" className={g.sectionTitle}>
          Members ({committee.members.length})
        </h2>
        {committee.members.length > 0 && (
          <table className={g.table}>
            <thead>
              <tr>
                <th scope="col" className={g.th}>
                  Name
                </th>
                <th scope="col" className={g.th}>
                  Role
                </th>
                <th scope="col" className={g.th}>
                  Appointed
                </th>
                <th scope="col" className={g.th}>
                  Qualification
                </th>
                {canManage && (
                  <th scope="col" className={g.th}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {committee.members.map((m) => (
                <tr key={m.id}>
                  <td className={g.td}>{m.user.name}</td>
                  <td className={g.td}>{humanize(m.role)}</td>
                  <td className={g.td}>{formatDay(m.appointedDate) || "—"}</td>
                  <td className={g.td}>
                    {m.isFinanceExpert && (
                      <StateWord tone="primary">CA / finance expert</StateWord>
                    )}
                    {m.qualificationNotes && (
                      <span className="block">{m.qualificationNotes}</span>
                    )}
                  </td>
                  {canManage && (
                    <td className={g.td}>
                      <RemoveMemberButton
                        committeeId={committee.id}
                        userId={m.userId}
                        name={m.user.name}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canManage && (
          <MemberForm
            committeeId={committee.id}
            users={users.map((u) => ({ id: u.id, name: u.name }))}
          />
        )}
      </section>

      <section className="space-y-3" aria-labelledby="meetings">
        <h2 id="meetings" className={g.sectionTitle}>
          Meetings
        </h2>
        {committee.meetings.length === 0 ? (
          <p className={g.meta}>No meetings recorded.</p>
        ) : (
          <table className={g.table}>
            <thead>
              <tr>
                <th scope="col" className={g.th}>
                  Date
                </th>
                <th scope="col" className={g.th}>
                  Meeting
                </th>
                <th scope="col" className={g.th}>
                  Status
                </th>
                <th scope="col" className={g.th}>
                  Quorum
                </th>
                <th scope="col" className={g.th}>
                  Decisions
                </th>
                <th scope="col" className={g.th}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {committee.meetings.map((m) => (
                <tr key={m.id}>
                  <td className={g.td}>{formatDay(m.meetingDate)}</td>
                  <td className={g.td}>
                    <Link
                      className={g.link}
                      href={`/governance/meetings/${m.id}`}
                    >
                      {m.title ?? "Meeting"}
                    </Link>
                  </td>
                  <td className={g.td}>
                    <StateWord
                      tone={
                        MEETING_TONE[m.status as keyof typeof MEETING_TONE] ??
                        "muted"
                      }
                    >
                      {humanize(m.status)}
                    </StateWord>
                  </td>
                  <td className={g.td}>
                    {m.quorumMet === null ? (
                      "—"
                    ) : m.quorumMet ? (
                      "Met"
                    ) : (
                      <StateWord tone="destructive">Not met</StateWord>
                    )}
                  </td>
                  <td className={g.td}>{m._count.decisions}</td>
                  <td className={g.td}>{m._count.actionItems}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canManage && <ScheduleMeetingForm committeeId={committee.id} />}
      </section>

      {canManage && (
        <section className="space-y-3" aria-labelledby="edit">
          <h2 id="edit" className={g.sectionTitle}>
            Registry details
          </h2>
          <CommitteeForm initial={formValues} />
        </section>
      )}
    </div>
  );
}
