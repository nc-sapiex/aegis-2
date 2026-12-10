"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { RiskRow, RiskPlanInput } from "@/data-access/risk-register";
import { createRisk } from "@/actions/risk-register/risks";
import {
  CONTROL_EFFECTIVENESS,
  RISK_CATEGORIES,
  RISK_STATUSES,
} from "@/lib/risk-register-engine";
import {
  ENTITY_TYPE_LABEL,
  type EntityType,
} from "@/lib/audit-universe-engine";
import {
  BUTTON,
  FIELD_INPUT,
  FIELD_LABEL,
  HEAD_ROW,
  LINK,
  PageTitle,
  ROW,
  SectionTitle,
  SidePanel,
  StateWord,
  TABLE,
  TD,
  TH,
  Tag,
  formatDay,
  formatScore5,
  humanize,
  useStatusLine,
  type Tone,
} from "./ui";

export interface Option {
  id: string;
  name: string;
}

const STATUS_TONE: Record<string, Tone> = {
  OPEN: "warning",
  ACCEPTED: "muted",
  MITIGATED: "success",
  CLOSED: "muted",
};

const PRIORITY_TONE: Record<string, Tone> = {
  HIGH: "destructive",
  MEDIUM: "warning",
  LOW: "muted",
};

export function KriSummary({ counts }: { counts: RiskRow["kriCounts"] }) {
  const total = counts.normal + counts.warning + counts.breach;
  if (total === 0) return <StateWord tone="muted">No KRIs</StateWord>;
  if (counts.breach > 0)
    return <StateWord tone="destructive">{counts.breach} breached</StateWord>;
  if (counts.warning > 0)
    return <StateWord tone="warning">{counts.warning} warning</StateWord>;
  return <StateWord tone="success">Within threshold</StateWord>;
}

export function RiskRegisterView({
  risks,
  planInputs,
  entities,
  owners,
  canManage,
}: {
  risks: RiskRow[];
  planInputs: RiskPlanInput[];
  entities: (Option & { entityType: string })[];
  owners: Option[];
  canManage: boolean;
}) {
  const [category, setCategory] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const statusLine = useStatusLine();

  const visible = risks.filter(
    (r) =>
      (!category || r.riskCategory === category) &&
      (!status || r.status === status),
  );
  const openCount = risks.filter((r) => r.status === "OPEN").length;
  const breachCount = risks.filter((r) => r.kriCounts.breach > 0).length;

  return (
    <div>
      <PageTitle
        title="Risk register"
        meta={`${risks.length} risks · ${openCount} open · ${breachCount} with a KRI breach`}
      >
        <Link href="/risk-register/simulate" className={LINK}>
          What-if simulation
        </Link>
        <Link href="/audit-universe" className={LINK}>
          Audit universe
        </Link>
        {canManage && (
          <button
            type="button"
            className={BUTTON}
            onClick={() => setAdding(true)}
            disabled={entities.length === 0}
          >
            Add risk
          </button>
        )}
      </PageTitle>

      {canManage && entities.length === 0 && (
        <p className="mb-3 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          Add auditable entities in the{" "}
          <Link href="/audit-universe" className={LINK}>
            audit universe
          </Link>{" "}
          before recording risks against them.
        </p>
      )}

      <div className="mb-2 flex flex-wrap gap-4">
        <label className="text-[13px]">
          Category{" "}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="ml-1 rounded-[2px] border border-[color:hsl(var(--border-strong))] px-1 py-1 text-[13px]"
          >
            <option value="">All</option>
            {RISK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {humanize(c)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[13px]">
          Status{" "}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="ml-1 rounded-[2px] border border-[color:hsl(var(--border-strong))] px-1 py-1 text-[13px]"
          >
            <option value="">All</option>
            {RISK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH}>Entity</th>
              <th className={TH}>Risk</th>
              <th className={`${TH} text-right`}>Inherent</th>
              <th className={TH}>Controls</th>
              <th className={`${TH} text-right`}>Residual</th>
              <th className={TH}>KRIs</th>
              <th className={TH}>Owner</th>
              <th className={TH}>Next review</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr className={ROW}>
                <td
                  colSpan={8}
                  className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
                >
                  No risks recorded.
                </td>
              </tr>
            )}
            {visible.map((r) => (
              <tr key={r.id} className={ROW}>
                <td className={TD}>
                  {r.entityName}
                  <div className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
                    {ENTITY_TYPE_LABEL[r.entityType as EntityType] ??
                      humanize(r.entityType)}
                  </div>
                </td>
                <td className={`${TD} max-w-[420px]`}>
                  <Link
                    href={`/risk-register/${r.id}`}
                    className="text-[color:hsl(var(--foreground))] underline-offset-2 hover:underline"
                  >
                    {r.riskStatement}
                  </Link>
                  <div className="mt-1 flex items-center gap-2">
                    <Tag tone="muted">{humanize(r.riskCategory)}</Tag>
                    <StateWord tone={STATUS_TONE[r.status] ?? "muted"}>
                      {humanize(r.status)}
                    </StateWord>
                  </div>
                </td>
                <td className={`${TD} text-right`}>
                  {formatScore5(r.inherentScore)}
                </td>
                <td className={TD}>{humanize(r.controlEffectiveness)}</td>
                <td className={`${TD} text-right font-medium`}>
                  {formatScore5(r.residualScore)}
                </td>
                <td className={TD}>
                  <KriSummary counts={r.kriCounts} />
                </td>
                <td className={TD}>{r.ownerName ?? "—"}</td>
                <td className={TD}>{formatDay(r.nextReviewDue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SectionTitle>Plan inputs</SectionTitle>
      <p className="mb-2 text-[13px] text-[color:hsl(var(--muted-foreground))]">
        The worse of each entity&apos;s RAM (or recorded) score and its live
        register score sets the RBIA priority and frequency fed to audit
        planning. Open KRI warnings and breaches add to the register score.
      </p>
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH}>Entity</th>
              <th className={`${TH} text-right`}>Base score</th>
              <th className={`${TH} text-right`}>Register score</th>
              <th className={`${TH} text-right`}>Composite</th>
              <th className={TH}>Priority</th>
              <th className={`${TH} text-right`}>RBIA frequency</th>
            </tr>
          </thead>
          <tbody>
            {planInputs.length === 0 && (
              <tr className={ROW}>
                <td
                  colSpan={6}
                  className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
                >
                  No active auditable entities.
                </td>
              </tr>
            )}
            {planInputs.map((p) => (
              <tr key={p.entityId} className={ROW}>
                <td className={TD}>
                  <Link href={`/audit-universe/${p.entityId}`} className={LINK}>
                    {p.name}
                  </Link>
                </td>
                <td className={`${TD} text-right`}>
                  {formatScore5(p.baseScore)}
                </td>
                <td className={`${TD} text-right`}>
                  {formatScore5(p.registerScore)}
                </td>
                <td className={`${TD} text-right font-medium`}>
                  {formatScore5(p.compositeScore)}
                </td>
                <td className={TD}>
                  <StateWord tone={PRIORITY_TONE[p.priority]}>
                    {p.priority}
                  </StateWord>
                </td>
                <td className={`${TD} text-right`}>
                  {p.frequencyMonths} months
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding && (
        <AddRiskPanel
          entities={entities}
          owners={owners}
          onClose={() => setAdding(false)}
          onStatus={statusLine.show}
        />
      )}
      {statusLine.node}
    </div>
  );
}

function AddRiskPanel({
  entities,
  owners,
  onClose,
  onStatus,
}: {
  entities: (Option & { entityType: string })[];
  owners: Option[];
  onClose: () => void;
  onStatus: (text: string, error?: boolean) => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    entityId: entities[0]?.id ?? "",
    riskStatement: "",
    riskCategory: "OPERATIONAL" as (typeof RISK_CATEGORIES)[number],
    likelihood: 3,
    impact: 3,
    controlEffectiveness: "ADEQUATE" as (typeof CONTROL_EFFECTIVENESS)[number],
    riskOwnerId: "",
    nextReviewDue: "",
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setSaving(true);
    const result = await createRisk({
      ...form,
      riskOwnerId: form.riskOwnerId || null,
      nextReviewDue: form.nextReviewDue || null,
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus("Added risk.");
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label="Add risk" onClose={onClose}>
      <label className={FIELD_LABEL}>
        Auditable entity
        <select
          value={form.entityId}
          onChange={(e) => set("entityId", e.target.value)}
          className={FIELD_INPUT}
        >
          {entities.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD_LABEL}>
        Risk statement
        <textarea
          value={form.riskStatement}
          onChange={(e) => set("riskStatement", e.target.value)}
          className={`${FIELD_INPUT} min-h-24 text-[16px]`}
        />
      </label>
      <label className={FIELD_LABEL}>
        Category
        <select
          value={form.riskCategory}
          onChange={(e) =>
            set("riskCategory", e.target.value as typeof form.riskCategory)
          }
          className={FIELD_INPUT}
        >
          {RISK_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {humanize(c)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={FIELD_LABEL}>
          Likelihood (1–5)
          <input
            type="number"
            min={1}
            max={5}
            step={1}
            value={form.likelihood}
            onChange={(e) => set("likelihood", Number(e.target.value))}
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Impact (1–5)
          <input
            type="number"
            min={1}
            max={5}
            step={1}
            value={form.impact}
            onChange={(e) => set("impact", Number(e.target.value))}
            className={FIELD_INPUT}
          />
        </label>
      </div>
      <label className={FIELD_LABEL}>
        Control effectiveness
        <select
          value={form.controlEffectiveness}
          onChange={(e) =>
            set(
              "controlEffectiveness",
              e.target.value as typeof form.controlEffectiveness,
            )
          }
          className={FIELD_INPUT}
        >
          {CONTROL_EFFECTIVENESS.map((c) => (
            <option key={c} value={c}>
              {humanize(c)}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD_LABEL}>
        Risk owner (optional)
        <select
          value={form.riskOwnerId}
          onChange={(e) => set("riskOwnerId", e.target.value)}
          className={FIELD_INPUT}
        >
          <option value="">No owner</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD_LABEL}>
        Next review due (optional)
        <input
          type="date"
          value={form.nextReviewDue}
          onChange={(e) => set("nextReviewDue", e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <button
        type="button"
        className={`${BUTTON} mt-4`}
        disabled={
          saving || !form.entityId || form.riskStatement.trim().length < 10
        }
        onClick={() => void save()}
      >
        Save
      </button>
    </SidePanel>
  );
}
