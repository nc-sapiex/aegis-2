import { cn } from "@/lib/utils";
import type { KpiResult, KpiState, KpiTarget } from "@/lib/ia-kpi-engine";
import { UNMEASURED_KPIS } from "@/lib/ia-kpi-engine";
import { q } from "./styles";

function formatValue(k: KpiResult): string {
  if (k.value === null) return "—";
  return k.unit === "percent" ? `${k.value.toFixed(1)}%` : `${k.value} days`;
}

function formatTarget(t: KpiTarget, unit: KpiResult["unit"]): string {
  const u = unit === "percent" ? "%" : " days";
  if (t.min !== undefined && t.max !== undefined)
    return `${t.min}–${t.max}${u}`;
  if (t.min !== undefined) return `≥ ${t.min}${u}`;
  if (t.max !== undefined) return `≤ ${t.max}${u}`;
  return "—";
}

const STATE_WORD: Record<KpiState, string> = {
  WITHIN_TARGET: "Within target",
  BELOW_TARGET: "Below target",
  ABOVE_TARGET: "Above target",
  NO_DATA: "No data",
};

function stateClass(k: KpiResult): string {
  if (k.state === "NO_DATA") return q.muted;
  if (k.state === "WITHIN_TARGET") return q.success;
  const bad =
    k.badWhen === "both" ||
    (k.badWhen === "low" && k.state === "BELOW_TARGET") ||
    (k.badWhen === "high" && k.state === "ABOVE_TARGET");
  return bad ? q.destructive : q.warning;
}

function basis(k: KpiResult): string {
  if (k.denominator === 0) return "Nothing to measure yet";
  if (k.unit === "days") return `${k.denominator} reports issued`;
  return `${k.numerator} of ${k.denominator}`;
}

/** "Audit Function Health" register: KPI, value, target, state, basis. */
export function KpiRegister({ kpis }: { kpis: KpiResult[] }) {
  return (
    <table className="w-full border-collapse tabular-nums">
      <thead>
        <tr>
          <th className={q.th}>Measure</th>
          <th className={cn(q.th, "text-right")}>Value</th>
          <th className={cn(q.th, "text-right")}>Target</th>
          <th className={q.th}>State</th>
          <th className={q.th}>Basis</th>
        </tr>
      </thead>
      <tbody>
        {kpis.map((k) => (
          <tr key={k.key}>
            <td className={q.td}>
              <div className="text-[14px]">{k.label}</div>
              <div className={cn("text-[12.5px]", q.muted)}>{k.definition}</div>
            </td>
            <td className={cn(q.td, "text-right text-[14px]")}>
              {formatValue(k)}
            </td>
            <td className={cn(q.td, "text-right", q.muted)}>
              {formatTarget(k.target, k.unit)}
            </td>
            <td className={q.td}>
              <span className={cn(q.stateWord, stateClass(k))}>
                {STATE_WORD[k.state]}
              </span>
            </td>
            <td className={cn(q.td, q.muted)}>{basis(k)}</td>
          </tr>
        ))}
        {UNMEASURED_KPIS.map((k) => (
          <tr key={k.label}>
            <td className={q.td}>
              <div className={cn("text-[14px]", q.muted)}>{k.label}</div>
            </td>
            <td className={cn(q.td, "text-right", q.muted)}>—</td>
            <td className={cn(q.td, "text-right", q.muted)}>{k.target}</td>
            <td className={q.td}>
              <span className={cn(q.stateWord, q.muted)}>Not measured</span>
            </td>
            <td className={cn(q.td, q.muted)}>{k.reason}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
