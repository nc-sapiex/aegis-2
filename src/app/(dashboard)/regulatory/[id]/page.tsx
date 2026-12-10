import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getParaActionOptions,
  getRegulatoryObservation,
} from "@/data-access/regulatory";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { getPermissions, hasPermission } from "@/lib/permissions";
import {
  atrActionLabel,
  atrStatusLabel,
  availableAtrActions,
  isAtrAction,
  isAtrEditable,
} from "@/lib/atr-state-machine";
import { ageingBandLabel, computeAgeing } from "@/lib/regulatory-ageing-engine";
import {
  authorityLabel,
  riskCategoryLabel,
  sourceLabel,
} from "@/lib/regulatory-hub";
import { formatCalendarDate } from "@/lib/atr-export";
import { cn } from "@/lib/utils";
import { AtrPanel } from "@/components/regulatory/atr-panel";
import { ParaActionsPanel } from "@/components/regulatory/para-actions-panel";
import {
  atrTone,
  destructiveInk,
  linkClass,
  muted,
  severityTagClass,
  stateWord,
} from "@/components/regulatory/ui";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function RegulatoryParaPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePermission("regulatory:read");
  await requireFeature(MODULE_FLAGS.regulatoryHub);
  const tenantId = session.user.tenantId;
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const para = await getRegulatoryObservation(tenantId, id);
  if (!para) notFound();

  const canManage = hasPermission(session.user.roles, "regulatory:manage");
  const options = canManage ? await getParaActionOptions(tenantId) : null;
  const actions = availableAtrActions({
    record: para,
    actorId: session.user.id,
    permissions: getPermissions(session.user.roles),
  });
  const ageing = computeAgeing(para, new Date());
  const name = (userId: string | null) =>
    userId ? (para.actorNames[userId] ?? "Unknown user") : "";

  return (
    <div className="max-w-5xl space-y-8">
      <div>
        <p className="text-[13px]">
          <Link href="/regulatory" className={linkClass}>
            Regulatory observations
          </Link>
        </p>
        <h1 className="text-[27px]">
          {para.referenceNo}
          {para.paraNo ? ` · para ${para.paraNo}` : ""}
        </h1>
        <p className={cn("text-[13px] tabular-nums", muted)}>
          {sourceLabel(para.source)} · received{" "}
          {formatCalendarDate(para.dateReceived)}
          {para.responseDueDate
            ? ` · ATR due ${formatCalendarDate(para.responseDueDate)}`
            : ""}{" "}
          · {ageing.ageDays} days ({ageingBandLabel(ageing.band)})
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className={cn(stateWord, atrTone(para.atrStatus))}>
            {atrStatusLabel(para.atrStatus)}
          </span>
          {ageing.overdue && (
            <span className={cn(stateWord, destructiveInk)}>
              Overdue {ageing.daysOverdue} days
            </span>
          )}
          <span className={severityTagClass(para.severity)}>
            {para.severity}
          </span>
          {para.riskCategory && (
            <span className={cn("text-[13px]", muted)}>
              {riskCategoryLabel(para.riskCategory)} risk
            </span>
          )}
          {para.escalationLevel > 0 && (
            <span className={cn("text-[13px]", muted)}>
              Escalated to L{para.escalationLevel}
            </span>
          )}
        </div>
      </div>

      <section className="border-t border-[color:hsl(var(--foreground))] pt-2">
        <h2 className="text-[16px]">Observation</h2>
        <p className="mt-2 text-[16px] whitespace-pre-wrap">
          {para.description}
        </p>
      </section>

      <ParaActionsPanel
        paraId={para.id}
        canManage={canManage && para.atrStatus !== "ACCEPTED"}
        options={options}
        actions={para.paraActions.map((a) => ({
          id: a.id,
          description: a.description,
          ownerDepartment: a.ownerDepartment,
          ownerBranch: a.ownerBranch?.name ?? null,
          ownerUser: a.ownerUser?.name ?? null,
          targetDate: formatCalendarDate(a.targetDate),
          status: a.status,
          linkedObservation: a.linkedObservation
            ? { id: a.linkedObservation.id, title: a.linkedObservation.title }
            : null,
          linkedComplianceItem: a.linkedComplianceItem
            ? {
                id: a.linkedComplianceItem.id,
                title: a.linkedComplianceItem.observation.title,
              }
            : null,
        }))}
      />

      <AtrPanel
        paraId={para.id}
        atrStatus={para.atrStatus}
        atrText={para.atrText ?? ""}
        canEdit={canManage && isAtrEditable(para.atrStatus)}
        actions={actions}
        authority={authorityLabel(para.source)}
        facts={{
          preparedBy: name(para.atrPreparedById),
          approvedBy: name(para.atrApprovedById),
          approvedOn: formatCalendarDate(para.atrApprovedAt),
          submittedOn: formatCalendarDate(para.submittedAt),
          submissionReference: para.submissionReference ?? "",
          acceptedOn: formatCalendarDate(para.acceptedAt),
          comments: para.rbiComments ?? "",
          reopenCount: para.reopenCount,
        }}
      />

      <section className="border-t border-[color:hsl(var(--foreground))] pt-2">
        <h2 className="text-[16px]">ATR history</h2>
        {para.atrEvents.length === 0 ? (
          <p className={cn("mt-2 text-[13px]", muted)}>No ATR steps yet.</p>
        ) : (
          <ol className="mt-2 text-[13px]">
            {para.atrEvents.map((e) => (
              <li
                key={e.id}
                className="border-b border-[color:hsl(var(--border))] py-2"
              >
                <span className="tabular-nums">
                  {e.createdAt.toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>{" "}
                · {isAtrAction(e.action) ? atrActionLabel(e.action) : e.action}{" "}
                · {atrStatusLabel(e.fromStatus)} → {atrStatusLabel(e.toStatus)}
                {e.actorId && (
                  <span className={muted}> · {name(e.actorId)}</span>
                )}
                {e.comment && (
                  <p className="mt-0.5 whitespace-pre-wrap">{e.comment}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
