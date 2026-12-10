import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  EARLY_WARNING_THRESHOLD,
  getCaDashboard,
} from "@/data-access/continuous-auditing";
import { CA_DOMAIN_SCHEMAS } from "@/lib/ca-data-schemas";
import {
  DATA_EXCEPTION_STATUSES,
  DATA_EXCEPTION_STATUS_LABEL,
} from "@/lib/ca-exception-workflow";
import { formatDate } from "@/lib/utils";
import { CaSubnav, SeverityTag } from "@/components/continuous-auditing/ca-ui";
import {
  CELL,
  HEADER_CELL,
  MUTED,
} from "@/components/continuous-auditing/ca-styles";

const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;

function pct(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

export default async function ContinuousMonitoringPage() {
  const session = await requirePermission("ca:read");
  await requireFeature(MODULE_FLAGS.continuousAuditing);
  const today = new Date().toISOString().slice(0, 10);
  const d = await getCaDashboard(session.user.tenantId, today);
  const maxWeek = Math.max(1, ...d.trend.map((w) => w.total));
  const openTotal = d.statusCounts.OPEN;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-[27px]">Continuous auditing</h1>
        <p className={`text-[13px] ${MUTED}`}>
          {d.lastRun
            ? `Last run ${formatDate(d.lastRun.startedAt)} (${d.lastRun.trigger === "SCHEDULED" ? "scheduled" : "on demand"}): ${d.lastRun.rulesEvaluated} rules, ${d.lastRun.exceptionsCreated} new exceptions.`
            : "No rule run yet. Upload data and install a rule pack to begin."}
        </p>
      </header>
      <CaSubnav />

      <section aria-labelledby="ca-kpi" className="space-y-2">
        <h2 id="ca-kpi" className="sr-only">
          Key figures
        </h2>
        <dl className="grid grid-cols-2 gap-4 border-t border-[color:hsl(var(--foreground))] pt-3 md:grid-cols-5">
          <div>
            <dt className={`text-[12px] tracking-[0.06em] uppercase ${MUTED}`}>
              Open exceptions
            </dt>
            <dd className="text-[27px] tabular-nums">
              <Link
                href="/continuous-auditing/exceptions?status=OPEN"
                className="underline decoration-[color:hsl(var(--border-strong))]"
              >
                {openTotal}
              </Link>
            </dd>
          </div>
          <div>
            <dt className={`text-[12px] tracking-[0.06em] uppercase ${MUTED}`}>
              Open critical / high
            </dt>
            <dd className="text-[27px] tabular-nums">
              {d.openBySeverity.CRITICAL} / {d.openBySeverity.HIGH}
            </dd>
          </div>
          <div>
            <dt className={`text-[12px] tracking-[0.06em] uppercase ${MUTED}`}>
              Population coverage
            </dt>
            <dd className="text-[27px] tabular-nums">
              {pct(d.coverage.populationPct)}
            </dd>
            <dd className={`text-[12.5px] tabular-nums ${MUTED}`}>
              {d.coverage.rowsTested} of {d.coverage.rowsIngested} rows tested
            </dd>
          </div>
          <div>
            <dt className={`text-[12px] tracking-[0.06em] uppercase ${MUTED}`}>
              Domain coverage
            </dt>
            <dd className="text-[27px] tabular-nums">
              {pct(d.coverage.domainPct)}
            </dd>
            <dd className={`text-[12.5px] tabular-nums ${MUTED}`}>
              {d.coverage.domainsCovered} of 6 data domains
            </dd>
          </div>
          <div>
            <dt className={`text-[12px] tracking-[0.06em] uppercase ${MUTED}`}>
              Branch coverage
            </dt>
            <dd className="text-[27px] tabular-nums">
              {pct(d.branchCoveragePct)}
            </dd>
          </div>
        </dl>
        <p className={`text-[12.5px] ${MUTED}`}>
          Population coverage: rows in each domain&apos;s latest upload tested
          by at least one active rule. Domain coverage: domains with current
          data and an active rule. Branch coverage: branches present in tested
          data.
        </p>
      </section>

      <section aria-labelledby="ca-pipeline">
        <h2 id="ca-pipeline" className="text-[17px]">
          Exception to audit pipeline
        </h2>
        <ol className="mt-2 grid grid-cols-2 gap-4 border-t border-[color:hsl(var(--foreground))] pt-3 md:grid-cols-5">
          {DATA_EXCEPTION_STATUSES.map((s) => (
            <li key={s}>
              <Link
                href={`/continuous-auditing/exceptions?status=${s}`}
                className="block"
              >
                <span
                  className={`block text-[12px] tracking-[0.06em] uppercase ${MUTED}`}
                >
                  {DATA_EXCEPTION_STATUS_LABEL[s]}
                </span>
                <span className="text-[22px] tabular-nums">
                  {d.statusCounts[s]}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="ca-trend">
        <h2 id="ca-trend" className="text-[17px]">
          Exceptions detected per week
        </h2>
        <div
          aria-hidden="true"
          className="mt-3 flex h-32 items-end gap-1 border-b border-[color:hsl(var(--foreground))]"
        >
          {d.trend.map((w) => (
            <div
              key={w.weekStart}
              className="flex flex-1 flex-col justify-end"
              title={`${formatDate(w.weekStart)}: ${w.total}`}
            >
              <div
                className="bg-[color:hsl(var(--primary))]"
                style={{ height: `${(w.total / maxWeek) * 100}%` }}
              />
            </div>
          ))}
        </div>
        <table className="mt-2 w-full">
          <caption className="sr-only">
            Exceptions detected per week by severity
          </caption>
          <thead>
            <tr>
              <th className={HEADER_CELL}>Week of</th>
              {SEVERITIES.map((s) => (
                <th key={s} className={HEADER_CELL}>
                  {s.toLowerCase()}
                </th>
              ))}
              <th className={HEADER_CELL}>Total</th>
            </tr>
          </thead>
          <tbody>
            {d.trend
              .filter((w) => w.total > 0)
              .reverse()
              .map((w) => (
                <tr
                  key={w.weekStart}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={`${CELL} tabular-nums`}>
                    {formatDate(w.weekStart)}
                  </td>
                  {SEVERITIES.map((s) => (
                    <td key={s} className={`${CELL} tabular-nums`}>
                      {w[s]}
                    </td>
                  ))}
                  <td className={`${CELL} tabular-nums`}>{w.total}</td>
                </tr>
              ))}
            {d.trend.every((w) => w.total === 0) && (
              <tr>
                <td colSpan={6} className={`${CELL} ${MUTED}`}>
                  No exceptions in the last 12 weeks.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="ca-by-rule">
          <h2 id="ca-by-rule" className="text-[17px]">
            By rule
          </h2>
          <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
            <thead className="border-b border-[color:hsl(var(--foreground))]">
              <tr>
                <th className={HEADER_CELL}>Rule</th>
                <th className={HEADER_CELL}>Severity</th>
                <th className={HEADER_CELL}>Open</th>
                <th className={HEADER_CELL}>All</th>
              </tr>
            </thead>
            <tbody>
              {d.byRule.length === 0 && (
                <tr>
                  <td colSpan={4} className={`${CELL} ${MUTED}`}>
                    No exceptions yet.
                  </td>
                </tr>
              )}
              {d.byRule.map((r) => (
                <tr
                  key={r.ruleId}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={CELL}>
                    <Link
                      href={`/continuous-auditing/exceptions?rule=${r.ruleId}`}
                      className="text-[color:hsl(var(--primary))] underline"
                    >
                      <span className="tabular-nums">{r.code}</span> {r.name}
                    </Link>
                  </td>
                  <td className={CELL}>
                    <SeverityTag severity={r.severity} />
                  </td>
                  <td className={`${CELL} tabular-nums`}>{r.open}</td>
                  <td className={`${CELL} tabular-nums`}>{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section aria-labelledby="ca-by-branch">
          <h2 id="ca-by-branch" className="text-[17px]">
            By branch
          </h2>
          <p className={`text-[12.5px] ${MUTED}`}>
            Early warning: {d.breaching.length} branch
            {d.breaching.length === 1 ? "" : "es"} with{" "}
            {EARLY_WARNING_THRESHOLD} or more open high or critical exceptions.
          </p>
          <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
            <thead className="border-b border-[color:hsl(var(--foreground))]">
              <tr>
                <th className={HEADER_CELL}>Branch</th>
                <th className={HEADER_CELL}>Open</th>
                <th className={HEADER_CELL}>Open high / critical</th>
                <th className={HEADER_CELL}>
                  <span className="sr-only">Warning</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {d.byBranch.length === 0 && (
                <tr>
                  <td colSpan={4} className={`${CELL} ${MUTED}`}>
                    No open exceptions.
                  </td>
                </tr>
              )}
              {d.byBranch.map((b) => (
                <tr
                  key={b.branchCode || "multiple"}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={`${CELL} tabular-nums`}>
                    {b.branchCode ? (
                      <Link
                        href={`/continuous-auditing/exceptions?branch=${encodeURIComponent(b.branchCode)}&status=OPEN`}
                        className="text-[color:hsl(var(--primary))] underline"
                      >
                        {b.branchCode}
                      </Link>
                    ) : (
                      "Several branches"
                    )}
                  </td>
                  <td className={`${CELL} tabular-nums`}>{b.open}</td>
                  <td className={`${CELL} tabular-nums`}>
                    {b.openHighOrCritical}
                  </td>
                  <td className={CELL}>
                    {b.openHighOrCritical >= EARLY_WARNING_THRESHOLD && (
                      <span className="text-[11px] tracking-[0.06em] text-[color:hsl(var(--destructive))] uppercase">
                        Breaching
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section aria-labelledby="ca-domains">
        <h2 id="ca-domains" className="text-[17px]">
          Data domains
        </h2>
        <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
          <thead className="border-b border-[color:hsl(var(--foreground))]">
            <tr>
              <th className={HEADER_CELL}>Domain</th>
              <th className={HEADER_CELL}>Rows in latest upload</th>
              <th className={HEADER_CELL}>Active rules</th>
              <th className={HEADER_CELL}>Tested</th>
            </tr>
          </thead>
          <tbody>
            {d.coverage.perDomain.map((p) => (
              <tr
                key={p.domain}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className={CELL}>{CA_DOMAIN_SCHEMAS[p.domain].label}</td>
                <td className={`${CELL} tabular-nums`}>
                  {p.hasUpload ? p.rows : "No data"}
                </td>
                <td className={`${CELL} tabular-nums`}>{p.activeRules}</td>
                <td className={CELL}>
                  <span
                    className={`text-[11px] tracking-[0.06em] uppercase ${p.tested ? "text-[color:hsl(var(--success))]" : MUTED}`}
                  >
                    {p.tested ? "Tested" : "Not tested"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
