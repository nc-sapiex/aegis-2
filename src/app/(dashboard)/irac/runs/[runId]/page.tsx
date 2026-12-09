import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getBranchNameMap,
  getIracRun,
  listIracRunExceptions,
} from "@/data-access/irac";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { formatAmount } from "@/lib/format-amount";
import {
  IRAC_CLASSES,
  IRAC_CLASS_LABEL,
  IRAC_DEVIATION_LABEL,
  IRAC_DEVIATION_TYPES,
  formatIsoDate,
  type IracDeviationType,
} from "@/lib/irac-engine";
import { cn } from "@/lib/utils";
import { BranchRegister } from "@/components/irac/branch-register";
import { RunFigures } from "@/components/irac/run-figures";
import { formatIstTimestamp } from "@/components/irac/format";
import {
  BUTTON,
  LINK,
  MUTED,
  SECTION_TITLE,
  TABLE,
  TD,
  TD_NUM,
  TH,
  TH_NUM,
} from "@/components/irac/styles";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHOWN = 500;

const SEVERITY_INK: Record<string, string> = {
  CRITICAL: "text-[color:hsl(var(--destructive))]",
  HIGH: "text-[color:hsl(var(--destructive))]",
  MEDIUM: "text-[color:hsl(var(--warning))]",
  LOW: "text-[color:hsl(var(--muted-foreground))]",
};

export default async function IracRunPage({
  params,
  searchParams,
}: {
  params: Promise<{ runId: string }>;
  searchParams: Promise<{ branch?: string; type?: string }>;
}) {
  const session = await requirePermission("irac:read");
  await requireFeature(MODULE_FLAGS.irac);
  const tenantId = session.user.tenantId;
  const { runId } = await params;
  const { branch, type } = await searchParams;
  if (!UUID.test(runId)) notFound();

  const run = await getIracRun(tenantId, runId);
  if (!run) notFound();

  const branchId = branch && UUID.test(branch) ? branch : undefined;
  const typeFilter = (IRAC_DEVIATION_TYPES as readonly string[]).includes(
    type ?? "",
  )
    ? (type as IracDeviationType)
    : undefined;

  const [branches, exceptions] = await Promise.all([
    getBranchNameMap(tenantId),
    listIracRunExceptions(tenantId, run.id, { branchId, type: typeFilter }),
  ]);
  const branchLabel = (id: string) => {
    const b = branches.get(id);
    return b ? `${b.code} · ${b.name}` : "Unknown branch";
  };
  const filterHref = (next: { branch?: string; type?: string }) => {
    const q = new URLSearchParams();
    if (next.branch) q.set("branch", next.branch);
    if (next.type) q.set("type", next.type);
    const s = q.toString();
    return `/irac/runs/${run.id}${s ? `?${s}` : ""}#exceptions`;
  };

  const log: [string, React.ReactNode][] = [
    ["As on", formatIsoDate(run.asOnDate)],
    ["Completed", formatIstTimestamp(run.completedAt)],
    ["Run by", run.runBy],
    ["Import file", run.fileName],
    ["File sha256", <span key="f">{run.fileHash}</span>],
    [
      "Rows rejected at import",
      run.importRejectedRows > 0 ? (
        <span key="r" className="text-[color:hsl(var(--warning))]">
          {run.importRejectedRows} (not in this run)
        </span>
      ) : (
        "0"
      ),
    ],
    [
      "Parameter version",
      run.parameterVersion === 0 ? (
        <span key="p" className="text-[color:hsl(var(--warning))]">
          0, shipped defaults not confirmed by the bank
        </span>
      ) : (
        String(run.parameterVersion)
      ),
    ],
    ["Inputs sha256", <span key="i">{run.inputsHash}</span>],
    ["Outputs sha256", <span key="o">{run.outputsHash}</span>],
  ];

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className={`text-[12.5px] ${MUTED}`}>
            <Link href="/irac" className={LINK}>
              IRAC &amp; provisioning
            </Link>
          </p>
          <h1 className="text-[27px]">
            IRAC run as on {formatIsoDate(run.asOnDate)}
          </h1>
          <p className={`text-[13px] ${MUTED}`}>
            A completed run is a permanent record; it is never edited. Run the
            import again to recompute.
          </p>
        </div>
        <a
          href={`/api/exports/irac?runId=${run.id}`}
          className={BUTTON}
          download
        >
          Export deviations (XLSX)
        </a>
      </div>

      <RunFigures summary={run.summary} />

      <section className="space-y-3" aria-labelledby="run-log">
        <h2 id="run-log" className={SECTION_TITLE}>
          Run log
        </h2>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 border-t border-[color:hsl(var(--foreground))] pt-3 text-[13px]">
          {log.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className={MUTED}>{k}</dt>
              <dd className="break-all">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="space-y-3" aria-labelledby="by-class">
        <h2 id="by-class" className={SECTION_TITLE}>
          Asset classification, bank and IRAC
        </h2>
        <table className={TABLE}>
          <thead>
            <tr>
              <th className={TH}>Class</th>
              <th className={TH_NUM}>Accounts per bank</th>
              <th className={TH_NUM}>Accounts per IRAC</th>
              <th className={TH_NUM}>Outstanding per IRAC</th>
            </tr>
          </thead>
          <tbody>
            {IRAC_CLASSES.map((c) => {
              const row = run.summary.byClass[c];
              return (
                <tr key={c}>
                  <td className={TD}>{IRAC_CLASS_LABEL[c]}</td>
                  <td className={TD_NUM}>{row.bankAccounts}</td>
                  <td className={TD_NUM}>{row.computedAccounts}</td>
                  <td className={TD_NUM}>
                    {formatAmount(row.computedOutstanding)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="space-y-3" aria-labelledby="branches">
        <h2 id="branches" className={SECTION_TITLE}>
          Branch-wise deviations
        </h2>
        <BranchRegister
          runId={run.id}
          rows={run.summary.byBranch}
          branches={branches}
          activeBranchId={branchId}
        />
      </section>

      <section className="space-y-3" aria-labelledby="exceptions">
        <h2 id="exceptions" className={SECTION_TITLE}>
          Exceptions
          {branchId && (
            <span className={`text-[13px] font-normal ${MUTED}`}>
              {" "}
              · {branchLabel(branchId)}
            </span>
          )}
        </h2>
        <nav
          aria-label="Filter exceptions"
          className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]"
        >
          <Link
            href={filterHref({ branch: branchId })}
            className={cn(LINK, !typeFilter && "font-semibold")}
            aria-current={!typeFilter ? "true" : undefined}
          >
            All types
          </Link>
          {IRAC_DEVIATION_TYPES.filter((t) => t !== "OVER_CLASSIFICATION").map(
            (t) => (
              <Link
                key={t}
                href={filterHref({ branch: branchId, type: t })}
                className={cn(LINK, typeFilter === t && "font-semibold")}
                aria-current={typeFilter === t ? "true" : undefined}
              >
                {IRAC_DEVIATION_LABEL[t]} ({run.summary.byDeviation[t]})
              </Link>
            ),
          )}
          {branchId && (
            <Link href={filterHref({ type: typeFilter })} className={LINK}>
              All branches
            </Link>
          )}
        </nav>
        {exceptions.length === 0 ? (
          <p className={`text-[13px] ${MUTED}`}>No exceptions.</p>
        ) : (
          <>
            <table className={TABLE}>
              <thead>
                <tr>
                  <th className={TH}>Account</th>
                  <th className={TH}>Branch</th>
                  <th className={TH}>Deviation</th>
                  <th className={TH}>Bank / IRAC class</th>
                  <th className={TH_NUM}>DPD</th>
                  <th className={TH_NUM}>Held</th>
                  <th className={TH_NUM}>Required</th>
                  <th className={TH_NUM}>Shortfall</th>
                </tr>
              </thead>
              <tbody>
                {exceptions.slice(0, SHOWN).map((e) => (
                  <tr key={e.id}>
                    <td className={TD}>
                      {e.accountNo}
                      <div
                        className={`text-[11px] tracking-[0.06em] uppercase ${SEVERITY_INK[e.severity]}`}
                      >
                        {e.severity}
                      </div>
                    </td>
                    <td className={TD}>{branchLabel(e.branchId)}</td>
                    <td className={TD}>
                      {IRAC_DEVIATION_LABEL[e.type]}
                      <div className={`text-[12.5px] ${MUTED}`}>{e.detail}</div>
                    </td>
                    <td className={TD}>
                      {IRAC_CLASS_LABEL[e.bankClassification]} /{" "}
                      {IRAC_CLASS_LABEL[e.computedClassification]}
                    </td>
                    <td className={TD_NUM}>{e.dpd}</td>
                    <td className={TD_NUM}>{formatAmount(e.bankProvision)}</td>
                    <td className={TD_NUM}>
                      {formatAmount(e.computedProvision)}
                    </td>
                    <td className={TD_NUM}>
                      {e.amount > 0 ? formatAmount(e.amount) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {exceptions.length > SHOWN && (
              <p className={`text-[12.5px] ${MUTED}`}>
                Showing {SHOWN} of {exceptions.length}. The XLSX export has
                every exception.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
