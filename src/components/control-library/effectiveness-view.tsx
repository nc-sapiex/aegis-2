import Link from "next/link";
import {
  heatmapCell,
  type EffectivenessSummary,
  type GroupRate,
  type Trend,
} from "@/lib/control-effectiveness-engine";
import { cn } from "@/lib/utils";
import { formatRate, humanize, rateInk } from "./format";

/**
 * Control effectiveness analytics (SDD p.45): trend over time, heatmap by
 * process area × branch, weakest controls with drill-down to test results.
 * Server-rendered; numbers are tabular, state is ink colour, never a tint.
 */

const HEADER_CELL =
  "py-2 pr-3 text-left text-[12px] font-normal uppercase tracking-[0.06em] text-[color:hsl(var(--muted-foreground))]";
const CELL = "py-2 pr-3 align-top text-[13px] tabular-nums";

const TREND_WORD: Record<Trend, { text: string; ink: string }> = {
  improving: { text: "Improving", ink: "text-[color:hsl(var(--success))]" },
  degrading: {
    text: "Degrading",
    ink: "text-[color:hsl(var(--destructive))]",
  },
  stable: { text: "Stable", ink: "text-[color:hsl(var(--muted-foreground))]" },
  insufficient: {
    text: "Not enough periods",
    ink: "text-[color:hsl(var(--muted-foreground))]",
  },
};

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="border-b border-[color:hsl(var(--foreground))] pb-1 text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
      {children}
    </h2>
  );
}

function GroupTable({ label, rows }: { label: string; rows: GroupRate[] }) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-b border-[color:hsl(var(--border))]">
          <th className={HEADER_CELL}>{label}</th>
          <th className={HEADER_CELL}>Pass rate</th>
          <th className={HEADER_CELL}>Effective</th>
          <th className={HEADER_CELL}>Ineffective</th>
          <th className={HEADER_CELL}>Not tested</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr
            key={r.key}
            className="border-b border-[color:hsl(var(--border))]"
          >
            <td className={CELL}>
              {label === "Area" ? humanize(r.label) : r.label}
            </td>
            <td className={cn(CELL, "font-medium", rateInk(r.passRate))}>
              {formatRate(r.passRate)}
            </td>
            <td className={CELL}>{r.effective}</td>
            <td className={CELL}>{r.ineffective}</td>
            <td className={CELL}>{r.notTested}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function EffectivenessView({
  summary,
  granularity,
}: {
  summary: EffectivenessSummary;
  granularity: "month" | "quarter";
}) {
  const tested = summary.overall.effective + summary.overall.ineffective;
  if (tested + summary.overall.notTested === 0) {
    return (
      <p className="py-6 text-[13px] text-[color:hsl(var(--muted-foreground))]">
        No concluded control tests yet. Results appear here once work-program
        items are concluded in engagements.
      </p>
    );
  }

  const trend = TREND_WORD[summary.trend];
  const weakest = summary.byControl.slice(0, 25);

  return (
    <div className="space-y-8">
      <dl className="flex flex-wrap gap-x-10 gap-y-2 border-b border-[color:hsl(var(--foreground))] pb-3">
        <div>
          <dt className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            Overall pass rate
          </dt>
          <dd
            className={cn(
              "text-[22px] tabular-nums",
              rateInk(summary.overall.passRate),
            )}
          >
            {formatRate(summary.overall.passRate)}
          </dd>
        </div>
        <div>
          <dt className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            Tests concluded
          </dt>
          <dd className="text-[22px] tabular-nums">
            {tested + summary.overall.notTested}
          </dd>
        </div>
        <div>
          <dt className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            Ineffective
          </dt>
          <dd className="text-[22px] text-[color:hsl(var(--destructive))] tabular-nums">
            {summary.overall.ineffective}
          </dd>
        </div>
        <div>
          <dt className="text-[12px] tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase">
            Trend
          </dt>
          <dd className={cn("text-[16px] leading-[33px]", trend.ink)}>
            {trend.text}
          </dd>
        </div>
      </dl>

      <section>
        <div className="flex items-end justify-between">
          <SectionTitle>Pass rate over time</SectionTitle>
          <div className="flex gap-3 pb-1 text-[13px]">
            <Link
              href="?period=quarter"
              aria-current={granularity === "quarter" ? "page" : undefined}
              className={cn(
                "underline",
                granularity === "quarter"
                  ? "text-[color:hsl(var(--foreground))]"
                  : "text-[color:hsl(var(--primary))]",
              )}
            >
              Quarterly
            </Link>
            <Link
              href="?period=month"
              aria-current={granularity === "month" ? "page" : undefined}
              className={cn(
                "underline",
                granularity === "month"
                  ? "text-[color:hsl(var(--foreground))]"
                  : "text-[color:hsl(var(--primary))]",
              )}
            >
              Monthly
            </Link>
          </div>
        </div>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[color:hsl(var(--border))]">
              <th className={HEADER_CELL}>Period</th>
              <th className={HEADER_CELL}>Pass rate</th>
              <th className={cn(HEADER_CELL, "w-1/2")}>
                <span className="sr-only">Pass rate bar</span>
              </th>
              <th className={HEADER_CELL}>Tested</th>
            </tr>
          </thead>
          <tbody>
            {summary.byPeriod.map((p) => (
              <tr
                key={p.period}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className={CELL}>{p.period}</td>
                <td className={cn(CELL, "font-medium", rateInk(p.passRate))}>
                  {formatRate(p.passRate)}
                </td>
                <td className="py-2 pr-3 align-middle" aria-hidden="true">
                  <div className="h-[6px] w-full border-b border-[color:hsl(var(--border))]">
                    <div
                      className="h-[6px] bg-[color:hsl(var(--primary))]"
                      style={{
                        width: `${Math.round((p.passRate ?? 0) * 100)}%`,
                      }}
                    />
                  </div>
                </td>
                <td className={CELL}>{p.effective + p.ineffective}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="overflow-x-auto">
        <SectionTitle>Heatmap · process area × branch</SectionTitle>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[color:hsl(var(--border))]">
              <th className={HEADER_CELL}>Area</th>
              {summary.heatmap.branches.map((b) => (
                <th key={b.key} className={HEADER_CELL}>
                  {b.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.heatmap.areas.map((area) => (
              <tr
                key={area}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className={CELL}>{humanize(area)}</td>
                {summary.heatmap.branches.map((b) => {
                  const cell = heatmapCell(summary, area, b.key);
                  return (
                    <td
                      key={b.key}
                      className={cn(CELL, rateInk(cell?.passRate ?? null))}
                      title={
                        cell
                          ? `${cell.effective} effective, ${cell.ineffective} ineffective, ${cell.notTested} not tested`
                          : "No tests"
                      }
                    >
                      {cell ? formatRate(cell.passRate) : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section>
          <SectionTitle>By process area</SectionTitle>
          <GroupTable label="Area" rows={summary.byArea} />
        </section>
        <section>
          <SectionTitle>By branch</SectionTitle>
          <GroupTable label="Branch" rows={summary.byBranch} />
        </section>
      </div>

      <section>
        <SectionTitle>Weakest controls</SectionTitle>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[color:hsl(var(--border))]">
              <th className={HEADER_CELL}>Control</th>
              <th className={HEADER_CELL}>Area</th>
              <th className={HEADER_CELL}>Pass rate</th>
              <th className={HEADER_CELL}>Effective</th>
              <th className={HEADER_CELL}>Ineffective</th>
              <th className={HEADER_CELL}>Not tested</th>
            </tr>
          </thead>
          <tbody>
            {weakest.map((c) => (
              <tr
                key={c.controlId}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className={CELL}>
                  <Link
                    href={`/controls/${c.controlId}`}
                    className="text-[color:hsl(var(--primary))] underline"
                  >
                    {c.controlCode}
                  </Link>
                  {c.isKeyControl && (
                    <span className="ml-2 text-[11px] tracking-[0.06em] text-[color:hsl(var(--primary))] uppercase">
                      Key
                    </span>
                  )}
                </td>
                <td className={CELL}>{humanize(c.processArea)}</td>
                <td className={cn(CELL, "font-medium", rateInk(c.passRate))}>
                  {formatRate(c.passRate)}
                </td>
                <td className={CELL}>{c.effective}</td>
                <td className={CELL}>{c.ineffective}</td>
                <td className={CELL}>{c.notTested}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
