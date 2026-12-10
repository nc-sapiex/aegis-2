import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAnyPermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getMeeting, listGovernanceUsers } from "@/data-access/governance";
import { formatDay, humanize, type AgendaPack } from "@/lib/governance-agenda";
import { GovernancePageHeader } from "@/components/governance/page-header";
import {
  ActionItemControls,
  ActionItemForm,
  AttachPackButton,
  DecisionForm,
  MinutesForm,
  MinutesUpload,
} from "@/components/governance/meeting-forms";
import { StateWord } from "@/components/governance/state-word";
import { g } from "@/components/governance/styles";
import type { MEETING_STATUSES } from "@/actions/governance/schemas";

export const dynamic = "force-dynamic";

const ACTION_TONE = {
  OPEN: "warning",
  DONE: "success",
  DROPPED: "muted",
} as const;

function asStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((v) =>
        typeof v === "string"
          ? v
          : v && typeof v === "object" && "title" in v
            ? String((v as { title: unknown }).title)
            : String(v),
      )
    : [];
}

/** One committee meeting: agenda, attendance, minutes, decisions, actions. */
export default async function MeetingPage({
  params,
}: {
  params: Promise<{ meetingId: string }>;
}) {
  const session = await requireAnyPermission([
    "committee:read",
    "committee:manage",
  ]);
  await requireFeature(MODULE_FLAGS.governance);
  const { meetingId } = await params;
  const meeting = await getMeeting(session, meetingId);
  if (!meeting) notFound();
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "committee:manage");
  const canAgenda = hasPermission(roles, "board:agenda");
  const people = canManage
    ? (await listGovernanceUsers(session)).map((u) => ({
        id: u.id,
        name: u.name,
      }))
    : [];
  const members = meeting.committee.members.map((m) => ({
    id: m.userId,
    name: m.user.name,
  }));
  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  const agenda = asStrings(meeting.agendaItems);
  const pack = meeting.agendaPack as unknown as AgendaPack | null;

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title={`${meeting.committee.name} — ${formatDay(meeting.meetingDate)}`}
        lede={[
          meeting.title,
          humanize(meeting.status),
          meeting.quorumMet === null
            ? null
            : meeting.quorumMet
              ? `quorum met (${meeting.attendees.length} present)`
              : `quorum not met (${meeting.attendees.length} of ${meeting.committee.quorum})`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <Link
            className={g.button}
            href={`/governance/committees/${meeting.committeeId}`}
          >
            Committee
          </Link>
        }
      />

      <section className="space-y-2" aria-labelledby="agenda">
        <h2 id="agenda" className={g.sectionTitle}>
          Agenda
        </h2>
        {agenda.length === 0 ? (
          <p className={g.meta}>No agenda recorded.</p>
        ) : (
          <ol className="list-decimal space-y-1 pl-6 text-[16px]">
            {agenda.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-3 pt-2 text-[13px]">
          {pack ? (
            <>
              <span className={g.muted}>
                ACB pack attached {formatDay(meeting.agendaPackAt)} ·{" "}
                {pack.sections.length} sections
              </span>
              {canAgenda && (
                <>
                  <a
                    className={g.link}
                    href={`/api/governance/agenda-pack?format=pdf&meetingId=${meeting.id}`}
                  >
                    Pack PDF
                  </a>
                  <a
                    className={g.link}
                    href={`/api/governance/agenda-pack?format=xlsx&meetingId=${meeting.id}`}
                  >
                    Pack XLSX
                  </a>
                </>
              )}
            </>
          ) : (
            <span className={g.muted}>No agenda pack attached.</span>
          )}
          {canManage && canAgenda && meeting.status === "SCHEDULED" && (
            <AttachPackButton meetingId={meeting.id} hasPack={!!pack} />
          )}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="minutes">
        <h2 id="minutes" className={g.sectionTitle}>
          Attendance and minutes
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          {meeting.minutesRef ? (
            <a
              className={g.link}
              href={`/api/download?key=${encodeURIComponent(meeting.minutesRef)}`}
            >
              Signed minutes file
            </a>
          ) : (
            <span className={g.muted}>No signed minutes uploaded.</span>
          )}
          {canManage && <MinutesUpload meetingId={meeting.id} />}
        </div>
        {canManage ? (
          <MinutesForm
            meetingId={meeting.id}
            members={members}
            initial={{
              status: meeting.status as (typeof MEETING_STATUSES)[number],
              attendees: meeting.attendees,
              minutesText: meeting.minutesText ?? "",
              agendaItems: agenda,
            }}
          />
        ) : (
          <>
            <p className="text-[13px]">
              <span className={g.muted}>Present: </span>
              {meeting.attendees
                .map((id) => nameOf.get(id) ?? "Former member")
                .join(", ") || "not recorded"}
            </p>
            {meeting.minutesText && (
              <div className="text-[16px] whitespace-pre-wrap">
                {meeting.minutesText}
              </div>
            )}
          </>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="decisions">
        <h2 id="decisions" className={g.sectionTitle}>
          Decisions ({meeting.decisions.length})
        </h2>
        {meeting.decisions.length > 0 && (
          <ol className="space-y-2">
            {meeting.decisions.map((d) => (
              <li
                key={d.id}
                className="border-b border-[color:hsl(var(--border))] pb-2 text-[16px]"
              >
                <span className={`${g.meta} mr-2 tabular-nums`}>
                  D{d.sequence}
                  {d.agendaRef ? ` · item ${d.agendaRef}` : ""}
                </span>
                {d.text}
              </li>
            ))}
          </ol>
        )}
        {canManage && <DecisionForm meetingId={meeting.id} />}
      </section>

      <section className="space-y-3" aria-labelledby="actions">
        <h2 id="actions" className={g.sectionTitle}>
          Action items ({meeting.actionItems.length})
        </h2>
        {meeting.actionItems.length > 0 && (
          <table className={g.table}>
            <thead>
              <tr>
                <th scope="col" className={g.th}>
                  Action
                </th>
                <th scope="col" className={g.th}>
                  Owner
                </th>
                <th scope="col" className={g.th}>
                  Due
                </th>
                <th scope="col" className={g.th}>
                  Status
                </th>
                {canManage && (
                  <th scope="col" className={g.th}>
                    <span className="sr-only">Change</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {meeting.actionItems.map((a) => (
                <tr key={a.id} id={`action-${a.id}`}>
                  <td className={g.td}>
                    {a.description}
                    {a.completionNote && (
                      <span className={`${g.meta} block`}>
                        {a.completionNote}
                      </span>
                    )}
                  </td>
                  <td className={g.td}>{a.owner?.name ?? "—"}</td>
                  <td className={g.td}>{formatDay(a.dueDate) || "—"}</td>
                  <td className={g.td}>
                    <StateWord
                      tone={
                        ACTION_TONE[a.status as keyof typeof ACTION_TONE] ??
                        "muted"
                      }
                    >
                      {humanize(a.status)}
                    </StateWord>
                  </td>
                  {canManage && (
                    <td className={g.td}>
                      <ActionItemControls
                        actionItemId={a.id}
                        status={a.status}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canManage && (
          <ActionItemForm
            meetingId={meeting.id}
            people={people}
            decisions={meeting.decisions.map((d) => ({
              id: d.id,
              sequence: d.sequence,
            }))}
          />
        )}
      </section>

      {meeting.reviewCompletions.length > 0 && (
        <section className="space-y-2" aria-labelledby="reviews">
          <h2 id="reviews" className={g.sectionTitle}>
            Mandated reviews placed at this meeting
          </h2>
          <ul className="text-[13px]">
            {meeting.reviewCompletions.map((c) => (
              <li key={c.id}>
                {c.reviewItem.title} · {c.periodKey}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
