"use client";

import * as React from "react";
import Link from "next/link";
import {
  CONTROL_EFFECTIVENESS,
  simulateWhatIf,
  type ControlEffectiveness,
  type SimulationEntity,
  type SimulationScenario,
} from "@/lib/risk-register-engine";
import {
  HEAD_ROW,
  LINK,
  PageTitle,
  ROW,
  SectionTitle,
  StateWord,
  TABLE,
  TD,
  TH,
  formatScore5,
  humanize,
  type Tone,
} from "./ui";

const PRIORITY_TONE: Record<string, Tone> = {
  HIGH: "destructive",
  MEDIUM: "warning",
  LOW: "muted",
};

type RiskOverride = NonNullable<SimulationScenario["riskOverrides"]>[string];

/**
 * Plan simulation (SDD p.43, "What-If Analysis"). Runs the pure engine in the
 * browser: nothing is written. Worsen an entity's composite by a percentage,
 * or change a risk's likelihood, impact or controls, and read the change in
 * priority, RBIA frequency and audits per year.
 */
export function WhatIfView({
  entities,
}: {
  entities: (SimulationEntity & { riskLabels: Record<string, string> })[];
}) {
  const [uplift, setUplift] = React.useState<Record<string, string>>({});
  const [overrides, setOverrides] = React.useState<
    Record<string, RiskOverride>
  >({});

  const scenario: SimulationScenario = React.useMemo(
    () => ({
      riskOverrides: overrides,
      entityUpliftPct: Object.fromEntries(
        Object.entries(uplift)
          .map(([id, v]) => [id, Number(v)] as const)
          .filter(([, n]) => Number.isFinite(n) && n !== 0),
      ),
    }),
    [overrides, uplift],
  );
  const { rows, summary } = React.useMemo(
    () => simulateWhatIf(entities, scenario),
    [entities, scenario],
  );

  function setOverride(riskId: string, patch: RiskOverride) {
    setOverrides((o) => ({ ...o, [riskId]: { ...o[riskId], ...patch } }));
  }

  const changedOnly = rows.filter((r) => r.changed);

  return (
    <div>
      <p className="mb-1 text-[13px]">
        <Link href="/risk-register" className={LINK}>
          Risk register
        </Link>
      </p>
      <PageTitle
        title="What-if simulation"
        meta="Nothing here is saved. Change scores to see how the audit plan would move."
      >
        <button
          type="button"
          className={LINK}
          onClick={() => {
            setUplift({});
            setOverrides({});
          }}
        >
          Reset
        </button>
      </PageTitle>

      <dl
        aria-live="polite"
        className="grid max-w-[640px] grid-cols-3 gap-4 border-t border-b border-[color:hsl(var(--foreground))] py-3 tabular-nums"
      >
        <div>
          <dt className="text-[12px] text-[color:hsl(var(--muted-foreground))]">
            Entities with a new frequency
          </dt>
          <dd className="text-[22px]">{summary.entitiesChanged}</dd>
        </div>
        <div>
          <dt className="text-[12px] text-[color:hsl(var(--muted-foreground))]">
            Newly high priority
          </dt>
          <dd className="text-[22px]">{summary.newlyHighPriority}</dd>
        </div>
        <div>
          <dt className="text-[12px] text-[color:hsl(var(--muted-foreground))]">
            Additional audits per year
          </dt>
          <dd className="text-[22px] text-[color:hsl(var(--primary))]">
            {summary.additionalAuditsPerYear > 0 ? "+" : ""}
            {summary.additionalAuditsPerYear.toFixed(2)}
          </dd>
        </div>
      </dl>

      <SectionTitle>Entities</SectionTitle>
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH}>Entity</th>
              <th className={TH}>Worsen by %</th>
              <th className={`${TH} text-right`}>Score now</th>
              <th className={`${TH} text-right`}>Simulated</th>
              <th className={TH}>Priority</th>
              <th className={TH}>RBIA frequency</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr className={ROW}>
                <td
                  colSpan={6}
                  className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
                >
                  No active auditable entities.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.entityId} className={ROW}>
                <td className={TD}>{r.name}</td>
                <td className={TD}>
                  <label className="sr-only" htmlFor={`uplift-${r.entityId}`}>
                    Worsen {r.name} by percent
                  </label>
                  <input
                    id={`uplift-${r.entityId}`}
                    type="number"
                    step={5}
                    value={uplift[r.entityId] ?? ""}
                    onChange={(e) =>
                      setUplift((u) => ({
                        ...u,
                        [r.entityId]: e.target.value,
                      }))
                    }
                    className="w-20 rounded-[2px] border border-[color:hsl(var(--border-strong))] px-2 py-1 text-[13px] tabular-nums"
                  />
                </td>
                <td className={`${TD} text-right`}>
                  {formatScore5(r.original.compositeScore)}
                </td>
                <td
                  className={`${TD} text-right ${r.changed ? "text-[color:hsl(var(--primary))]" : ""}`}
                >
                  {formatScore5(r.simulated.compositeScore)}
                </td>
                <td className={TD}>
                  <StateWord tone={PRIORITY_TONE[r.original.priority]}>
                    {r.original.priority}
                  </StateWord>
                  {r.simulated.priority !== r.original.priority && (
                    <>
                      {" → "}
                      <StateWord tone={PRIORITY_TONE[r.simulated.priority]}>
                        {r.simulated.priority}
                      </StateWord>
                    </>
                  )}
                </td>
                <td className={TD}>
                  {r.original.frequencyMonths} months
                  {r.simulated.frequencyMonths !==
                    r.original.frequencyMonths && (
                    <span className="text-[color:hsl(var(--primary))]">
                      {" "}
                      → {r.simulated.frequencyMonths} months
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SectionTitle>Risks</SectionTitle>
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH}>Entity</th>
              <th className={TH}>Risk</th>
              <th className={TH}>Likelihood</th>
              <th className={TH}>Impact</th>
              <th className={TH}>Controls</th>
            </tr>
          </thead>
          <tbody>
            {entities.flatMap((e) =>
              e.risks.map((r) => {
                const o = overrides[r.id] ?? {};
                const label = e.riskLabels[r.id] ?? r.id;
                return (
                  <tr key={r.id} className={ROW}>
                    <td className={TD}>{e.name}</td>
                    <td className={`${TD} max-w-[360px]`}>{label}</td>
                    {(["likelihood", "impact"] as const).map((field) => (
                      <td key={field} className={TD}>
                        <select
                          aria-label={`${humanize(field)} for ${label}`}
                          value={o[field] ?? r[field]}
                          onChange={(ev) =>
                            setOverride(r.id, {
                              [field]: Number(ev.target.value),
                            })
                          }
                          className="rounded-[2px] border border-[color:hsl(var(--border-strong))] px-1 py-1 text-[13px]"
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </td>
                    ))}
                    <td className={TD}>
                      <select
                        aria-label={`Controls for ${label}`}
                        value={o.controlEffectiveness ?? r.controlEffectiveness}
                        onChange={(ev) =>
                          setOverride(r.id, {
                            controlEffectiveness: ev.target
                              .value as ControlEffectiveness,
                          })
                        }
                        className="rounded-[2px] border border-[color:hsl(var(--border-strong))] px-1 py-1 text-[13px]"
                      >
                        {CONTROL_EFFECTIVENESS.map((c) => (
                          <option key={c} value={c}>
                            {humanize(c)}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
      {changedOnly.length > 0 && (
        <p className="mt-3 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
          {changedOnly.length} entit{changedOnly.length === 1 ? "y" : "ies"}{" "}
          changed in this scenario.
        </p>
      )}
    </div>
  );
}
