import Link from "next/link";
import { requireAnyPermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listCommittees } from "@/data-access/governance";
import {
  compositionFlags,
  meetingCadence,
  type MeetingFrequency,
} from "@/lib/governance-calendar-engine";
import { formatDay, humanize } from "@/lib/governance-agenda";
import { COMMITTEE_TYPE_LABELS } from "@/actions/governance/schemas";
import { GovernancePageHeader } from "@/components/governance/page-header";
import { CommitteeForm } from "@/components/governance/committee-form";
import { StateWord } from "@/components/governance/state-word";
import { g } from "@/components/governance/styles";

export const dynamic = "force-dynamic";

/** Committee registry (SDD p68 board_committees): Board, ACB, RMC and others. */
export default async function CommitteesPage() {
  const session = await requireAnyPermission([
    "committee:read",
    "committee:manage",
  ]);
  await requireFeature(MODULE_FLAGS.governance);
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "committee:manage");
  const committees = await listCommittees(session);
  const today = new Date();

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title="Committees"
        lede="Board and committee registry: composition, quorum and meeting cadence this financial year."
      />

      {committees.length === 0 ? (
        <p className={g.meta}>No committees registered yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={g.table}>
            <thead>
              <tr>
                <th scope="col" className={g.th}>
                  Committee
                </th>
                <th scope="col" className={g.th}>
                  Members
                </th>
                <th scope="col" className={g.th}>
                  Quorum
                </th>
                <th scope="col" className={g.th}>
                  Frequency
                </th>
                <th scope="col" className={g.th}>
                  Meetings this FY
                </th>
                <th scope="col" className={g.th}>
                  Last meeting
                </th>
              </tr>
            </thead>
            <tbody>
              {committees.map((c) => {
                const held = c.meetings
                  .filter((m) => m.status === "COMPLETED")
                  .map((m) => m.meetingDate);
                const cadence = meetingCadence(
                  c.meetingFrequency as MeetingFrequency | null,
                  c.minMeetingsPerYear,
                  held,
                  today,
                );
                const flags = compositionFlags(
                  c.committeeType,
                  c.members,
                  c.quorum,
                );
                const last = held[0];
                return (
                  <tr key={c.id}>
                    <td className={g.td}>
                      <Link
                        className={g.link}
                        href={`/governance/committees/${c.id}`}
                      >
                        {c.name}
                      </Link>
                      <span className={`${g.meta} block`}>
                        {COMMITTEE_TYPE_LABELS[
                          c.committeeType as keyof typeof COMMITTEE_TYPE_LABELS
                        ] ?? humanize(c.committeeType)}
                        {!c.isActive && " · inactive"}
                      </span>
                      {flags.map((f) => (
                        <span key={f} className="block">
                          <StateWord tone="warning">{f}</StateWord>
                        </span>
                      ))}
                    </td>
                    <td className={g.td}>{c.members.length}</td>
                    <td className={g.td}>{c.quorum ?? "—"}</td>
                    <td className={g.td}>
                      {c.meetingFrequency ? humanize(c.meetingFrequency) : "—"}
                    </td>
                    <td className={g.td}>
                      {cadence.held} held
                      {cadence.required > 0 &&
                        ` of ${cadence.required} required`}
                      {cadence.shortfall > 0 && (
                        <span className="block">
                          <StateWord tone="destructive">
                            {cadence.shortfall} behind schedule
                          </StateWord>
                        </span>
                      )}
                    </td>
                    <td className={g.td}>{last ? formatDay(last) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canManage && (
        <section className="space-y-3" aria-labelledby="add-committee">
          <h2 id="add-committee" className={g.sectionTitle}>
            Add a committee
          </h2>
          <CommitteeForm />
        </section>
      )}
    </div>
  );
}
