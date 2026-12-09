import Link from "next/link";
import { requireAnyPermission } from "@/lib/guards";
import {
  requireFeature,
  getEnabledFeatures,
} from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { buildAgendaPack } from "@/data-access/governance-agenda";
import {
  listOpenActionItems,
  listUpcomingMeetings,
} from "@/data-access/governance";
import { getBoardReports } from "@/data-access/reports";
import { formatDay } from "@/lib/governance-agenda";
import { GovernancePageHeader } from "@/components/governance/page-header";
import { AgendaSectionView } from "@/components/governance/agenda-section-view";
import { g } from "@/components/governance/styles";

export const dynamic = "force-dynamic";

/**
 * ACB member workspace (SDD p67): a read-only consolidation of audit status,
 * unrectified irregularities with ageing, mandated reviews and policy review
 * status, built from the same live sections as the agenda pack. Nothing on
 * this page writes.
 */
export default async function GovernanceWorkspacePage() {
  const session = await requireAnyPermission([
    "board:workspace",
    "committee:read",
    "committee:manage",
    "policy:read",
    "policy:manage",
  ]);
  await requireFeature(MODULE_FLAGS.governance);
  const roles = session.user.roles;

  if (!hasPermission(roles, "board:workspace")) {
    return (
      <div className="space-y-6">
        <GovernancePageHeader roles={roles} title="Governance" />
        <p className={g.meta}>
          The ACB workspace is for Board and ACB members. Use the committee
          registry or policy library above.
        </p>
      </div>
    );
  }

  const today = new Date();
  const [pack, meetings, actions, boardReports] = await Promise.all([
    buildAgendaPack(session, {
      today,
      enabledFeatures: await getEnabledFeatures(session.user.tenantId),
    }),
    listUpcomingMeetings(session, today, 5),
    listOpenActionItems(session),
    // Existing board reports (RPT-03); null for roles without report access.
    getBoardReports(session),
  ]);
  const show = new Set([
    "audit_plan_progress",
    "serious_irregularities",
    "frauds",
    "overdue_items",
    "compliance_status",
    "rbia_ratings",
    "board_calendar",
    "policy_reviews",
  ]);

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title="ACB workspace"
        lede={`Live position for ${pack.periodLabel}. Read-only; figures are recomputed each time the page opens.`}
        actions={
          hasPermission(roles, "board:agenda") ? (
            <a
              className={g.button}
              href="/api/governance/agenda-pack?format=pdf"
            >
              Download current pack (PDF)
            </a>
          ) : undefined
        }
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <section className="space-y-2" aria-labelledby="upcoming">
          <h2 id="upcoming" className={g.sectionTitle}>
            Upcoming meetings
          </h2>
          {meetings.length === 0 ? (
            <p className={g.meta}>No meetings scheduled.</p>
          ) : (
            <ul className="text-[13px]">
              {meetings.map((m) => (
                <li
                  key={m.id}
                  className="flex justify-between border-b border-[color:hsl(var(--border))] py-2"
                >
                  <Link
                    className={g.link}
                    href={`/governance/meetings/${m.id}`}
                  >
                    {m.committee.name}
                    {m.title ? ` — ${m.title}` : ""}
                  </Link>
                  <span className="tabular-nums">
                    {formatDay(m.meetingDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="space-y-2" aria-labelledby="actions">
          <h2 id="actions" className={g.sectionTitle}>
            Open committee actions ({actions.length})
          </h2>
          {actions.length === 0 ? (
            <p className={g.meta}>No open actions.</p>
          ) : (
            <ul className="text-[13px]">
              {actions.slice(0, 8).map((a) => (
                <li
                  key={a.id}
                  className="border-b border-[color:hsl(var(--border))] py-2"
                >
                  <Link
                    className={g.link}
                    href={`/governance/meetings/${a.meeting.id}#action-${a.id}`}
                  >
                    {a.description}
                  </Link>
                  <span className={`${g.meta} block`}>
                    {a.meeting.committee.name}
                    {a.owner ? ` · ${a.owner.name}` : ""}
                    {a.dueDate ? ` · due ${formatDay(a.dueDate)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {(boardReports || hasPermission(roles, "compliance:acb_report")) && (
        <section className="space-y-2" aria-labelledby="board-reports">
          <h2 id="board-reports" className={g.sectionTitle}>
            Board reports
          </h2>
          {boardReports && boardReports.length > 0 ? (
            <ul className="text-[13px]">
              {boardReports.slice(0, 4).map((r) => (
                <li
                  key={r.id}
                  className="flex justify-between border-b border-[color:hsl(var(--border))] py-2"
                >
                  {r.s3Key ? (
                    <a
                      className={g.link}
                      href={`/api/download?key=${encodeURIComponent(r.s3Key)}`}
                    >
                      {r.title}
                    </a>
                  ) : (
                    <span>{r.title}</span>
                  )}
                  <span className="tabular-nums">
                    {formatDay(r.generatedAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={g.meta}>No board reports generated yet.</p>
          )}
          {hasPermission(roles, "compliance:acb_report") && (
            <Link className={g.link} href="/compliance/acb">
              ACB report builder for escalated compliance items
            </Link>
          )}
        </section>
      )}

      {pack.sections
        .filter((s) => show.has(s.key))
        .map((s) => (
          <AgendaSectionView key={s.key} section={s} maxRows={10} />
        ))}
    </div>
  );
}
