import { requireAnyPermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getBoardCalendarData, listCommittees } from "@/data-access/governance";
import {
  addDays,
  buildReviewCalendar,
  fiscalYearOf,
  summarizeCalendar,
  type ReviewFrequency,
} from "@/lib/governance-calendar-engine";
import { formatDay, humanize } from "@/lib/governance-agenda";
import { GovernancePageHeader } from "@/components/governance/page-header";
import {
  CompleteReviewForm,
  ReviewItemForm,
  SeedDefaultsButton,
} from "@/components/governance/calendar-forms";
import { REVIEW_TONE, StateWord } from "@/components/governance/state-word";
import { g } from "@/components/governance/styles";

export const dynamic = "force-dynamic";

/**
 * Board review calendar (SDD p67): RBI's suggested items for the Board / ACB
 * with their frequency, due dates for this financial year and completion.
 */
export default async function BoardCalendarPage() {
  const session = await requireAnyPermission([
    "board:workspace",
    "board:reporting",
  ]);
  await requireFeature(MODULE_FLAGS.governance);
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "board:reporting");
  const today = new Date();
  const fy = fiscalYearOf(today);
  const fyStart = new Date(Date.UTC(fy, 3, 1));
  const fyEnd = new Date(Date.UTC(fy + 1, 2, 31));

  const [{ items, completions }, committees] = await Promise.all([
    getBoardCalendarData(session),
    canManage ? listCommittees(session) : Promise.resolve([]),
  ]);
  const occurrences = buildReviewCalendar(
    items.map((i) => ({
      id: i.id,
      title: i.title,
      frequency: i.frequency as ReviewFrequency,
      dueDayOffset: i.dueDayOffset,
      isActive: i.isActive,
      activeFrom: i.createdAt,
    })),
    completions,
    {
      // Include last year's overdue tail so nothing unplaced drops off.
      from: addDays(fyStart, -180),
      to: addDays(fyEnd, 60),
      today,
    },
  ).filter((o) => o.status !== "COMPLETED" || o.dueDate >= fyStart);
  const counts = summarizeCalendar(occurrences);
  const completionOf = new Map(
    completions.map((c) => [`${c.reviewItemId}|${c.periodKey}`, c]),
  );
  const meetingOptions = committees.flatMap((c) =>
    c.meetings.map((m) => ({
      id: m.id,
      label: `${c.name} — ${formatDay(m.meetingDate)}`,
    })),
  );

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title="Board review calendar"
        lede={`FY ${fy}-${String((fy + 1) % 100).padStart(2, "0")}: ${counts.COMPLETED} placed, ${counts.OVERDUE} overdue, ${counts.DUE_SOON} due in 14 days, ${counts.UPCOMING} upcoming.`}
        actions={
          canManage && items.length === 0 ? <SeedDefaultsButton /> : undefined
        }
      />

      {items.length === 0 ? (
        <p className={g.meta}>
          No reviews on the calendar yet.
          {canManage && " Start from RBI's suggested list."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className={g.table}>
            <thead>
              <tr>
                <th scope="col" className={g.th}>
                  Review
                </th>
                <th scope="col" className={g.th}>
                  Period
                </th>
                <th scope="col" className={g.th}>
                  Due
                </th>
                <th scope="col" className={g.th}>
                  Status
                </th>
                <th scope="col" className={g.th}>
                  Placed
                </th>
              </tr>
            </thead>
            <tbody>
              {occurrences.map((o) => {
                const done = completionOf.get(
                  `${o.reviewItemId}|${o.periodKey}`,
                );
                const tone = REVIEW_TONE[o.status];
                return (
                  <tr
                    key={`${o.reviewItemId}-${o.periodKey}`}
                    id={`${o.reviewItemId}-${o.periodKey}`}
                  >
                    <td className={g.td}>
                      {o.title}
                      <span className={`${g.meta} block`}>
                        {humanize(o.frequency)}
                      </span>
                    </td>
                    <td className={g.td}>{o.periodLabel}</td>
                    <td className={g.td}>{formatDay(o.dueDate)}</td>
                    <td className={g.td}>
                      <StateWord tone={tone.tone}>
                        {o.status === "OVERDUE"
                          ? `${tone.word} ${o.daysOverdue} days`
                          : tone.word}
                      </StateWord>
                      {o.completedLate && (
                        <span className="block">
                          <StateWord tone="warning">Placed late</StateWord>
                        </span>
                      )}
                    </td>
                    <td className={g.td}>
                      {done ? (
                        <>
                          {formatDay(done.completedAt)}
                          {done.meeting && (
                            <span className={`${g.meta} block`}>
                              {done.meeting.committee.name},{" "}
                              {formatDay(done.meeting.meetingDate)}
                            </span>
                          )}
                          {done.notes && (
                            <span className={`${g.meta} block`}>
                              {done.notes}
                            </span>
                          )}
                        </>
                      ) : canManage ? (
                        <CompleteReviewForm
                          reviewItemId={o.reviewItemId}
                          periodKey={o.periodKey}
                          meetings={meetingOptions}
                          label={`${o.title}, ${o.periodLabel}`}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <section className="space-y-2" aria-labelledby="items">
        <h2 id="items" className={g.sectionTitle}>
          Reviews tracked ({items.length})
        </h2>
        <table className={g.table}>
          <thead>
            <tr>
              <th scope="col" className={g.th}>
                Review
              </th>
              <th scope="col" className={g.th}>
                Frequency
              </th>
              <th scope="col" className={g.th}>
                Due
              </th>
              <th scope="col" className={g.th}>
                Placed before
              </th>
              <th scope="col" className={g.th}>
                Data source
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td className={g.td}>
                  {i.title}
                  {i.isMandated && (
                    <span className="block">
                      <StateWord tone="primary">RBI suggested</StateWord>
                    </span>
                  )}
                  {!i.isActive && (
                    <span className="block">
                      <StateWord tone="muted">Inactive</StateWord>
                    </span>
                  )}
                </td>
                <td className={g.td}>{humanize(i.frequency)}</td>
                <td className={g.td}>{i.dueDayOffset} days after period end</td>
                <td className={g.td}>{i.committee?.name ?? "—"}</td>
                <td className={g.td}>{i.dataSource ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {canManage && (
          <div className="space-y-3 pt-2">
            {items.length > 0 && <SeedDefaultsButton />}
            <ReviewItemForm
              committees={committees.map((c) => ({ id: c.id, name: c.name }))}
            />
          </div>
        )}
      </section>
    </div>
  );
}
