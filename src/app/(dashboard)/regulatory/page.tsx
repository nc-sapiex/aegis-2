import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  listRegulatoryObservations,
  listRegulatoryReferences,
} from "@/data-access/regulatory";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  atrStatusLabel,
  ATR_STATUSES,
  isAtrStatus,
} from "@/lib/atr-state-machine";
import {
  AGEING_BANDS,
  ageingBandLabel,
  computeAgeing,
  summarizeAgeing,
} from "@/lib/regulatory-ageing-engine";
import {
  departmentLabel,
  isRegulatorySource,
  REGULATORY_SOURCES,
  riskCategoryLabel,
  sourceLabel,
} from "@/lib/regulatory-hub";
import { formatCalendarDate } from "@/lib/atr-export";
import { cn } from "@/lib/utils";
import { EscalationButton } from "@/components/regulatory/escalation-button";
import {
  atrTone,
  buttonPlain,
  buttonPrimary,
  destructiveInk,
  ink,
  linkClass,
  muted,
  severityTagClass,
  stateWord,
  tableHead,
  tableRow,
} from "@/components/regulatory/ui";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  source?: string;
  status?: string;
  reference?: string;
  view?: string;
}>;

export default async function RegulatoryHubPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await requirePermission("regulatory:read");
  await requireFeature(MODULE_FLAGS.regulatoryHub);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "regulatory:manage");

  const sp = await searchParams;
  const source = sp.source && isRegulatorySource(sp.source) ? sp.source : "";
  const status = sp.status && isAtrStatus(sp.status) ? sp.status : "";
  const reference = sp.reference?.slice(0, 50) ?? "";
  const showAll = sp.view === "all";

  const [rows, allOpen, references] = await Promise.all([
    listRegulatoryObservations(tenantId, {
      source: source || undefined,
      atrStatus: status || undefined,
      referenceNo: reference || undefined,
      openOnly: !showAll,
    }),
    listRegulatoryObservations(tenantId, { openOnly: true }),
    listRegulatoryReferences(tenantId),
  ]);

  const asOf = new Date();
  const summary = summarizeAgeing(allOpen, asOf);
  const sourcesInUse = REGULATORY_SOURCES.filter((s) => summary.bySource[s]);

  const exportQuery = new URLSearchParams({
    ...(source ? { source } : {}),
    ...(reference ? { reference } : {}),
  }).toString();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[27px]">Regulatory observations</h1>
          <p className={cn("text-[13px]", muted)}>
            RBI inspection, statutory, concurrent and internal audit paras, with
            their action taken reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a
            className={buttonPlain}
            href={`/api/exports/regulatory-atr?format=xlsx${exportQuery ? `&${exportQuery}` : ""}`}
          >
            Export ATR (XLSX)
          </a>
          <a
            className={buttonPlain}
            href={`/api/exports/regulatory-atr?format=pdf${exportQuery ? `&${exportQuery}` : ""}`}
          >
            Export ATR (PDF)
          </a>
          {canManage && <EscalationButton />}
          {canManage && (
            <Link className={buttonPrimary} href="/regulatory/new">
              Record paras
            </Link>
          )}
        </div>
      </div>

      <section aria-labelledby="ageing-heading">
        <div className="flex items-baseline justify-between border-t border-[color:hsl(var(--foreground))] pt-2">
          <h2 id="ageing-heading" className="text-[16px]">
            Ageing of open paras
          </h2>
          <p className={cn("text-[13px] tabular-nums", muted)}>
            {summary.totalOpen} open · {summary.overdue} overdue ·{" "}
            {summary.awaitingAuthority} awaiting authority
          </p>
        </div>
        <table className="mt-2 w-full text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className={cn(tableHead, "py-2")}>Source</th>
              {AGEING_BANDS.map((b) => (
                <th key={b} className={cn(tableHead, "py-2 text-right")}>
                  {ageingBandLabel(b)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sourcesInUse.length === 0 ? (
              <tr className={tableRow}>
                <td colSpan={5} className={cn("py-3", muted)}>
                  No open paras.
                </td>
              </tr>
            ) : (
              sourcesInUse.map((s) => (
                <tr key={s} className={tableRow}>
                  <td className="py-2">{sourceLabel(s)}</td>
                  {AGEING_BANDS.map((b) => (
                    <td
                      key={b}
                      className={cn(
                        "py-2 text-right",
                        b === "180+" && summary.bySource[s][b] > 0
                          ? destructiveInk
                          : "",
                      )}
                    >
                      {summary.bySource[s][b]}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="register-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-t border-[color:hsl(var(--foreground))] pt-2">
          <h2 id="register-heading" className="text-[16px]">
            Para register
          </h2>
          <form
            className="flex flex-wrap items-end gap-3 text-[13px]"
            method="get"
          >
            <label className={muted}>
              Source{" "}
              <select
                name="source"
                defaultValue={source}
                className="rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-1 py-1"
              >
                <option value="">All</option>
                {REGULATORY_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {sourceLabel(s)}
                  </option>
                ))}
              </select>
            </label>
            <label className={muted}>
              Reference{" "}
              <select
                name="reference"
                defaultValue={reference}
                className="rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-1 py-1"
              >
                <option value="">All</option>
                {references.map((r) => (
                  <option
                    key={`${r.source}-${r.referenceNo}`}
                    value={r.referenceNo}
                  >
                    {r.referenceNo} ({r.paraCount})
                  </option>
                ))}
              </select>
            </label>
            <label className={muted}>
              ATR status{" "}
              <select
                name="status"
                defaultValue={status}
                className="rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-1 py-1"
              >
                <option value="">Any</option>
                {ATR_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {atrStatusLabel(s)}
                  </option>
                ))}
              </select>
            </label>
            <label className={cn("flex items-center gap-1", muted)}>
              <input
                type="checkbox"
                name="view"
                value="all"
                defaultChecked={showAll}
              />
              Include accepted
            </label>
            <button type="submit" className={buttonPlain}>
              Filter
            </button>
          </form>
        </div>

        <table className="mt-2 w-full text-[13px] tabular-nums">
          <thead className="sticky top-0 bg-[color:hsl(var(--background))]">
            <tr>
              <th className={cn(tableHead, "py-2 pr-3")}>Reference · para</th>
              <th className={cn(tableHead, "py-2 pr-3")}>Observation</th>
              <th className={cn(tableHead, "py-2 pr-3")}>Owners</th>
              <th className={cn(tableHead, "py-2 pr-3")}>Received</th>
              <th className={cn(tableHead, "py-2 pr-3")}>Due</th>
              <th className={cn(tableHead, "py-2 text-right")}>Age</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr className={tableRow}>
                <td colSpan={6} className={cn("py-3", muted)}>
                  No paras match.{" "}
                  {canManage && (
                    <Link className={linkClass} href="/regulatory/new">
                      Record an inspection report&apos;s paras
                    </Link>
                  )}
                </td>
              </tr>
            )}
            {rows.map((r) => {
              const ageing = computeAgeing(r, asOf);
              const owners = [
                ...new Set(
                  r.paraActions.flatMap((a) =>
                    [
                      departmentLabel(a.ownerDepartment),
                      a.ownerBranch?.name,
                    ].filter((v): v is string => Boolean(v)),
                  ),
                ),
              ];
              return (
                <tr key={r.id} className={tableRow}>
                  <td className="py-2.5 pr-3">
                    <Link href={`/regulatory/${r.id}`} className={linkClass}>
                      {r.referenceNo}
                      {r.paraNo ? ` · ${r.paraNo}` : ""}
                    </Link>
                    <div
                      className={cn("mt-0.5", stateWord, atrTone(r.atrStatus))}
                    >
                      {atrStatusLabel(r.atrStatus)}
                    </div>
                    <div className={cn("text-[12.5px]", muted)}>
                      {sourceLabel(r.source)}
                    </div>
                  </td>
                  <td className={cn("max-w-[36rem] py-2.5 pr-3", ink)}>
                    <span className={severityTagClass(r.severity)}>
                      {r.severity}
                    </span>
                    {r.riskCategory && (
                      <span className={cn("ml-2 text-[12.5px]", muted)}>
                        {riskCategoryLabel(r.riskCategory)}
                      </span>
                    )}
                    <p className="mt-1 line-clamp-2">{r.description}</p>
                  </td>
                  <td className="py-2.5 pr-3">
                    {owners.length ? (
                      owners.join(", ")
                    ) : (
                      <span className={muted}>Not mapped</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    {formatCalendarDate(r.dateReceived)}
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    {formatCalendarDate(r.responseDueDate) || (
                      <span className={muted}>—</span>
                    )}
                    {ageing.overdue && (
                      <div className={cn(stateWord, destructiveInk)}>
                        Overdue {ageing.daysOverdue} d
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    {ageing.ageDays} d
                    <div className={cn("text-[12.5px]", muted)}>
                      {ageingBandLabel(ageing.band)}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
