import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import {
  requireFeature,
  getEnabledFeatures,
} from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { buildAgendaPack } from "@/data-access/governance-agenda";
import { listUpcomingMeetings } from "@/data-access/governance";
import { formatDay } from "@/lib/governance-agenda";
import { GovernancePageHeader } from "@/components/governance/page-header";
import { AgendaSectionView } from "@/components/governance/agenda-section-view";
import { AttachPackButton } from "@/components/governance/meeting-forms";
import { g } from "@/components/governance/styles";

export const dynamic = "force-dynamic";

/**
 * ACB agenda builder (SDD p67): the quarterly pack assembled from live data —
 * serious irregularities, frauds, compliance status, overdue items, audit
 * plan progress, RBIA ratings — downloadable as PDF or XLSX, and attachable
 * to a scheduled meeting as a snapshot.
 */
export default async function AgendaBuilderPage() {
  const session = await requirePermission("board:agenda");
  await requireFeature(MODULE_FLAGS.governance);
  const roles = session.user.roles;
  const canAttach = hasPermission(roles, "committee:manage");
  const today = new Date();
  const [pack, meetings] = await Promise.all([
    buildAgendaPack(session, {
      today,
      generatedBy: session.user.name,
      enabledFeatures: await getEnabledFeatures(session.user.tenantId),
    }),
    canAttach ? listUpcomingMeetings(session, today, 20) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title="ACB agenda builder"
        lede={`${pack.title} for ${pack.periodLabel}, assembled from live data. ${pack.sections.length} agenda items${pack.gaps.length ? `; ${pack.gaps.length} with nothing to report or no data source yet` : ""}.`}
        actions={
          <>
            <a
              className={g.button}
              href="/api/governance/agenda-pack?format=xlsx"
            >
              Download XLSX
            </a>
            <a
              className={g.primary}
              href="/api/governance/agenda-pack?format=pdf"
            >
              Download PDF
            </a>
          </>
        }
      />

      {hasPermission(roles, "compliance:acb_report") && (
        <p className={g.meta}>
          Escalated compliance items are consolidated item by item in the{" "}
          <Link className={g.link} href="/compliance/acb">
            ACB report builder
          </Link>
          ; this pack carries their count under the compliance status summary.
        </p>
      )}

      {canAttach && (
        <section className="space-y-2" aria-labelledby="attach">
          <h2 id="attach" className={g.sectionTitle}>
            Attach to a scheduled meeting
          </h2>
          {meetings.length === 0 ? (
            <p className={g.meta}>
              No scheduled meetings. Schedule one from the committee page.
            </p>
          ) : (
            <ul className="text-[13px]">
              {meetings.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:hsl(var(--border))] py-2"
                >
                  <Link
                    className={g.link}
                    href={`/governance/meetings/${m.id}`}
                  >
                    {m.committee.name} — {formatDay(m.meetingDate)}
                    {m.title ? ` · ${m.title}` : ""}
                  </Link>
                  <AttachPackButton
                    meetingId={m.id}
                    hasPack={m.agendaPackAt !== null}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <ol className="space-y-1 border-t border-[color:hsl(var(--foreground))] pt-2 text-[13px]">
        {pack.sections.map((s) => (
          <li key={s.key} className="flex justify-between">
            <a className={g.link} href={`#sec-${s.key}`}>
              {s.number}. {s.title}
            </a>
            <span className={g.muted}>
              {s.status === "ready"
                ? `${s.rows.length} rows`
                : s.status === "empty"
                  ? "Nothing to report"
                  : "Not connected"}
            </span>
          </li>
        ))}
      </ol>

      {pack.sections.map((s) => (
        <AgendaSectionView key={s.key} section={s} />
      ))}
    </div>
  );
}
