"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { RiskDetail } from "@/data-access/risk-register";
import { updateRisk } from "@/actions/risk-register/risks";
import {
  createKri,
  recordKriValue,
  updateKriThresholds,
} from "@/actions/risk-register/kris";
import {
  linkRiskToEngagement,
  unlinkRiskFromEngagement,
} from "@/actions/risk-register/linkages";
import {
  CONTROL_EFFECTIVENESS,
  KRI_DIRECTIONS,
  LINKAGE_TYPES,
  RISK_CATEGORIES,
  RISK_STATUSES,
  THEMATIC_AREAS,
  type KriDirection,
} from "@/lib/risk-register-engine";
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
  toDateInput,
  useStatusLine,
  type Tone,
} from "./ui";
import type { Option } from "./risk-register-view";

const KRI_TONE: Record<string, Tone> = {
  NORMAL: "success",
  WARNING: "warning",
  BREACH: "destructive",
};
const KRI_WORD: Record<string, string> = {
  NORMAL: "Within threshold",
  WARNING: "Warning",
  BREACH: "Breached",
};

type Panel = "edit" | "kri" | "link" | { thresholds: string } | null;

function parseOptionalNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function RiskDetailView({
  risk,
  owners,
  engagements,
  canManage,
}: {
  risk: RiskDetail;
  owners: Option[];
  engagements: { id: string; label: string }[];
  canManage: boolean;
}) {
  const router = useRouter();
  const statusLine = useStatusLine();
  const [panel, setPanel] = React.useState<Panel>(null);
  const [readings, setReadings] = React.useState<Record<string, string>>({});
  const close = React.useCallback(() => setPanel(null), []);

  async function record(kriId: string) {
    const value = parseOptionalNumber(readings[kriId] ?? "");
    if (value === null) {
      statusLine.show("Enter a number.", true);
      return;
    }
    const result = await recordKriValue({ kriId, value });
    if (!result.success) {
      statusLine.show(result.error, true);
      return;
    }
    setReadings((r) => ({ ...r, [kriId]: "" }));
    statusLine.show(
      result.data.newBreach
        ? "Saved. Breach recorded; the risk owner has been notified."
        : `Saved. ${KRI_WORD[result.data.breachStatus]}.`,
    );
    router.refresh();
  }

  async function unlink(linkageId: string) {
    const result = await unlinkRiskFromEngagement({ linkageId });
    if (!result.success) {
      statusLine.show(result.error, true);
      return;
    }
    statusLine.show("Link removed.");
    router.refresh();
  }

  const thresholdKri =
    panel && typeof panel === "object"
      ? risk.kris.find((k) => k.id === panel.thresholds)
      : undefined;

  return (
    <div>
      <p className="mb-1 text-[13px]">
        <Link href="/risk-register" className={LINK}>
          Risk register
        </Link>
      </p>
      <PageTitle
        title={risk.entity.name}
        meta={`${humanize(risk.riskCategory)} risk · ${humanize(risk.status)}`}
      >
        {canManage && (
          <button
            type="button"
            className={BUTTON}
            onClick={() => setPanel("edit")}
          >
            Edit risk
          </button>
        )}
      </PageTitle>

      <p className="max-w-[760px] text-[16px]">{risk.riskStatement}</p>
      {risk.mitigationPlan && (
        <p className="mt-2 max-w-[760px] text-[13px] text-[color:hsl(var(--muted-foreground))]">
          Mitigation: {risk.mitigationPlan}
        </p>
      )}

      <table className={`${TABLE} mt-4 max-w-[760px]`}>
        <thead>
          <tr className={HEAD_ROW}>
            <th className={TH}>Likelihood</th>
            <th className={TH}>Impact</th>
            <th className={`${TH} text-right`}>Inherent</th>
            <th className={TH}>Controls</th>
            <th className={`${TH} text-right`}>Residual</th>
            <th className={TH}>Owner</th>
            <th className={TH}>Last audited</th>
            <th className={TH}>Next review</th>
          </tr>
        </thead>
        <tbody>
          <tr className={ROW}>
            <td className={TD}>{risk.likelihood}</td>
            <td className={TD}>{risk.impact}</td>
            <td className={`${TD} text-right`}>
              {formatScore5(risk.inherentScore)}
            </td>
            <td className={TD}>
              {humanize(risk.controlEffectiveness)} (×{risk.controlScore})
            </td>
            <td className={`${TD} text-right font-medium`}>
              {formatScore5(risk.residualScore)}
            </td>
            <td className={TD}>{risk.owner?.name ?? "—"}</td>
            <td className={TD}>{formatDay(risk.lastAuditedAt)}</td>
            <td className={TD}>{formatDay(risk.nextReviewDue)}</td>
          </tr>
        </tbody>
      </table>

      <SectionTitle>Key risk indicators</SectionTitle>
      {canManage && (
        <button
          type="button"
          className={`${BUTTON} mb-2`}
          onClick={() => setPanel("kri")}
        >
          Add KRI
        </button>
      )}
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH}>Indicator</th>
              <th className={`${TH} text-right`}>Current</th>
              <th className={TH}>Warning band</th>
              <th className={TH}>Breach when</th>
              <th className={TH}>Updated</th>
              {canManage && <th className={TH}>Record reading</th>}
            </tr>
          </thead>
          <tbody>
            {risk.kris.length === 0 && (
              <tr className={ROW}>
                <td
                  colSpan={canManage ? 6 : 5}
                  className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
                >
                  No KRIs defined.
                </td>
              </tr>
            )}
            {risk.kris.map((k) => {
              const unit = k.unit ? ` ${k.unit}` : "";
              const breachWhen =
                k.direction === "HIGHER_IS_WORSE"
                  ? k.thresholdHigh !== null
                    ? `≥ ${k.thresholdHigh}${unit}`
                    : "—"
                  : k.thresholdLow !== null
                    ? `≤ ${k.thresholdLow}${unit}`
                    : "—";
              return (
                <tr key={k.id} className={ROW}>
                  <td className={TD}>
                    {k.name}
                    <div>
                      <StateWord tone={KRI_TONE[k.breachStatus] ?? "muted"}>
                        {KRI_WORD[k.breachStatus] ?? k.breachStatus}
                      </StateWord>
                    </div>
                  </td>
                  <td className={`${TD} text-right`}>
                    {k.currentValue === null ? "—" : `${k.currentValue}${unit}`}
                  </td>
                  <td className={TD}>
                    {k.thresholdLow ?? "—"} to {k.thresholdHigh ?? "—"}
                    {unit}
                    {canManage && (
                      <button
                        type="button"
                        className={`${LINK} ml-2`}
                        onClick={() => setPanel({ thresholds: k.id })}
                      >
                        Change
                      </button>
                    )}
                  </td>
                  <td className={TD}>{breachWhen}</td>
                  <td className={TD}>{formatDay(k.lastUpdated)}</td>
                  {canManage && (
                    <td className={TD}>
                      <label className="sr-only" htmlFor={`reading-${k.id}`}>
                        New reading for {k.name}
                      </label>
                      <input
                        id={`reading-${k.id}`}
                        type="number"
                        step="any"
                        value={readings[k.id] ?? ""}
                        onChange={(e) =>
                          setReadings((r) => ({
                            ...r,
                            [k.id]: e.target.value,
                          }))
                        }
                        className="w-24 rounded-[2px] border border-[color:hsl(var(--border-strong))] px-2 py-1 text-[13px] tabular-nums"
                      />
                      <button
                        type="button"
                        className={`${LINK} ml-2`}
                        onClick={() => void record(k.id)}
                      >
                        Save
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <SectionTitle>Linked engagements</SectionTitle>
      {canManage && (
        <button
          type="button"
          className={`${BUTTON} mb-2`}
          onClick={() => setPanel("link")}
          disabled={engagements.length === 0}
        >
          Link engagement
        </button>
      )}
      <table className={TABLE}>
        <thead>
          <tr className={HEAD_ROW}>
            <th className={TH}>Engagement</th>
            <th className={TH}>Theme</th>
            <th className={TH}>Link</th>
            <th className={TH}>Status</th>
            {canManage && <th className={TH} />}
          </tr>
        </thead>
        <tbody>
          {risk.linkages.length === 0 && (
            <tr className={ROW}>
              <td
                colSpan={canManage ? 5 : 4}
                className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
              >
                Not yet covered by an engagement.
              </td>
            </tr>
          )}
          {risk.linkages.map((l) => (
            <tr key={l.id} className={ROW}>
              <td className={TD}>
                {l.engagement?.auditNumber ??
                  l.engagement?.auditType ??
                  "Engagement"}
                {l.engagement?.branch ? ` · ${l.engagement.branch.name}` : ""}
              </td>
              <td className={TD}>
                <Tag tone="muted">{humanize(l.thematicArea)}</Tag>
              </td>
              <td className={TD}>{humanize(l.linkageType)}</td>
              <td className={TD}>
                {l.engagement ? humanize(l.engagement.status) : "—"}
              </td>
              {canManage && (
                <td className={TD}>
                  <button
                    type="button"
                    className={LINK}
                    onClick={() => void unlink(l.id)}
                  >
                    Remove
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {panel === "edit" && (
        <EditRiskPanel
          risk={risk}
          owners={owners}
          onClose={close}
          onStatus={statusLine.show}
        />
      )}
      {panel === "kri" && (
        <AddKriPanel
          riskId={risk.id}
          onClose={close}
          onStatus={statusLine.show}
        />
      )}
      {panel === "link" && (
        <LinkPanel
          riskId={risk.id}
          engagements={engagements}
          onClose={close}
          onStatus={statusLine.show}
        />
      )}
      {thresholdKri && (
        <ThresholdPanel
          kri={thresholdKri}
          onClose={close}
          onStatus={statusLine.show}
        />
      )}
      {statusLine.node}
    </div>
  );
}

type PanelProps = {
  onClose: () => void;
  onStatus: (text: string, error?: boolean) => void;
};

function EditRiskPanel({
  risk,
  owners,
  onClose,
  onStatus,
}: PanelProps & { risk: RiskDetail; owners: Option[] }) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    riskStatement: risk.riskStatement,
    riskCategory: risk.riskCategory as (typeof RISK_CATEGORIES)[number],
    status: risk.status as (typeof RISK_STATUSES)[number],
    likelihood: risk.likelihood,
    impact: risk.impact,
    controlEffectiveness: risk.controlEffectiveness,
    riskOwnerId: risk.owner?.id ?? "",
    mitigationPlan: risk.mitigationPlan ?? "",
    nextReviewDue: toDateInput(risk.nextReviewDue),
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setSaving(true);
    const result = await updateRisk({
      riskId: risk.id,
      ...form,
      riskOwnerId: form.riskOwnerId || null,
      mitigationPlan: form.mitigationPlan || null,
      nextReviewDue: form.nextReviewDue || null,
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus(`Saved. Residual ${result.data.residualScore.toFixed(2)}.`);
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label="Edit risk" onClose={onClose}>
      <label className={FIELD_LABEL}>
        Risk statement
        <textarea
          value={form.riskStatement}
          onChange={(e) => set("riskStatement", e.target.value)}
          className={`${FIELD_INPUT} min-h-24 text-[16px]`}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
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
        <label className={FIELD_LABEL}>
          Status
          <select
            value={form.status}
            onChange={(e) =>
              set("status", e.target.value as typeof form.status)
            }
            className={FIELD_INPUT}
          >
            {RISK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </select>
        </label>
        <label className={FIELD_LABEL}>
          Likelihood (1–5)
          <input
            type="number"
            min={1}
            max={5}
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
        Risk owner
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
        Mitigation plan
        <textarea
          value={form.mitigationPlan}
          onChange={(e) => set("mitigationPlan", e.target.value)}
          className={`${FIELD_INPUT} min-h-20`}
        />
      </label>
      <label className={FIELD_LABEL}>
        Next review due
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
        disabled={saving}
        onClick={() => void save()}
      >
        Save
      </button>
    </SidePanel>
  );
}

function AddKriPanel({
  riskId,
  onClose,
  onStatus,
}: PanelProps & { riskId: string }) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    unit: "",
    direction: "HIGHER_IS_WORSE" as KriDirection,
    frequency: "MONTHLY" as "DAILY" | "WEEKLY" | "MONTHLY" | "QUARTERLY",
    thresholdLow: "",
    thresholdHigh: "",
    currentValue: "",
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setSaving(true);
    const result = await createKri({
      riskId,
      name: form.name,
      unit: form.unit || null,
      direction: form.direction,
      frequency: form.frequency,
      thresholdLow: parseOptionalNumber(form.thresholdLow),
      thresholdHigh: parseOptionalNumber(form.thresholdHigh),
      currentValue: parseOptionalNumber(form.currentValue),
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus(`Added KRI. ${KRI_WORD[result.data.breachStatus]}.`);
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label="Add KRI" onClose={onClose}>
      <label className={FIELD_LABEL}>
        Indicator name
        <input
          type="text"
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={FIELD_LABEL}>
          Unit (optional)
          <input
            type="text"
            value={form.unit}
            onChange={(e) => set("unit", e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Measured
          <select
            value={form.frequency}
            onChange={(e) =>
              set("frequency", e.target.value as typeof form.frequency)
            }
            className={FIELD_INPUT}
          >
            {["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY"].map((f) => (
              <option key={f} value={f}>
                {humanize(f)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <DirectionAndBand
        direction={form.direction}
        low={form.thresholdLow}
        high={form.thresholdHigh}
        onDirection={(d) => set("direction", d)}
        onLow={(v) => set("thresholdLow", v)}
        onHigh={(v) => set("thresholdHigh", v)}
      />
      <label className={FIELD_LABEL}>
        Current value (optional)
        <input
          type="number"
          step="any"
          value={form.currentValue}
          onChange={(e) => set("currentValue", e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <button
        type="button"
        className={`${BUTTON} mt-4`}
        disabled={saving || form.name.trim().length < 2}
        onClick={() => void save()}
      >
        Save
      </button>
    </SidePanel>
  );
}

function DirectionAndBand(props: {
  direction: KriDirection;
  low: string;
  high: string;
  onDirection: (d: KriDirection) => void;
  onLow: (v: string) => void;
  onHigh: (v: string) => void;
}) {
  return (
    <>
      <label className={FIELD_LABEL}>
        Direction
        <select
          value={props.direction}
          onChange={(e) => props.onDirection(e.target.value as KriDirection)}
          className={FIELD_INPUT}
        >
          {KRI_DIRECTIONS.map((d) => (
            <option key={d} value={d}>
              {d === "HIGHER_IS_WORSE"
                ? "Higher is worse (e.g. gross NPA %)"
                : "Lower is worse (e.g. CRAR)"}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={FIELD_LABEL}>
          Lower threshold
          <input
            type="number"
            step="any"
            value={props.low}
            onChange={(e) => props.onLow(e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
        <label className={FIELD_LABEL}>
          Upper threshold
          <input
            type="number"
            step="any"
            value={props.high}
            onChange={(e) => props.onHigh(e.target.value)}
            className={FIELD_INPUT}
          />
        </label>
      </div>
      <p className="mt-2 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
        {props.direction === "HIGHER_IS_WORSE"
          ? "Warning at or above the lower threshold; breach at or above the upper."
          : "Warning at or below the upper threshold; breach at or below the lower."}
      </p>
    </>
  );
}

function ThresholdPanel({
  kri,
  onClose,
  onStatus,
}: PanelProps & { kri: RiskDetail["kris"][number] }) {
  const router = useRouter();
  const [direction, setDirection] = React.useState(
    kri.direction as KriDirection,
  );
  const [low, setLow] = React.useState(kri.thresholdLow?.toString() ?? "");
  const [high, setHigh] = React.useState(kri.thresholdHigh?.toString() ?? "");
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    const result = await updateKriThresholds({
      kriId: kri.id,
      direction,
      thresholdLow: parseOptionalNumber(low),
      thresholdHigh: parseOptionalNumber(high),
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus(`Saved. ${KRI_WORD[result.data.breachStatus]}.`);
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label={`Thresholds: ${kri.name}`} onClose={onClose}>
      <DirectionAndBand
        direction={direction}
        low={low}
        high={high}
        onDirection={setDirection}
        onLow={setLow}
        onHigh={setHigh}
      />
      <button
        type="button"
        className={`${BUTTON} mt-4`}
        disabled={saving}
        onClick={() => void save()}
      >
        Save
      </button>
    </SidePanel>
  );
}

function LinkPanel({
  riskId,
  engagements,
  onClose,
  onStatus,
}: PanelProps & {
  riskId: string;
  engagements: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [engagementId, setEngagementId] = React.useState(
    engagements[0]?.id ?? "",
  );
  const [thematicArea, setThematicArea] =
    React.useState<(typeof THEMATIC_AREAS)[number]>("COMPLIANCE");
  const [linkageType, setLinkageType] =
    React.useState<(typeof LINKAGE_TYPES)[number]>("DIRECT");
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    const result = await linkRiskToEngagement({
      riskId,
      engagementId,
      thematicArea,
      linkageType,
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus("Linked engagement.");
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label="Link engagement" onClose={onClose}>
      <label className={FIELD_LABEL}>
        Engagement
        <select
          value={engagementId}
          onChange={(e) => setEngagementId(e.target.value)}
          className={FIELD_INPUT}
        >
          {engagements.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD_LABEL}>
        Theme
        <select
          value={thematicArea}
          onChange={(e) =>
            setThematicArea(e.target.value as (typeof THEMATIC_AREAS)[number])
          }
          className={FIELD_INPUT}
        >
          {THEMATIC_AREAS.map((t) => (
            <option key={t} value={t}>
              {humanize(t)}
            </option>
          ))}
        </select>
      </label>
      <label className={FIELD_LABEL}>
        Link type
        <select
          value={linkageType}
          onChange={(e) =>
            setLinkageType(e.target.value as (typeof LINKAGE_TYPES)[number])
          }
          className={FIELD_INPUT}
        >
          {LINKAGE_TYPES.map((t) => (
            <option key={t} value={t}>
              {humanize(t)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={`${BUTTON} mt-4`}
        disabled={saving || !engagementId}
        onClick={() => void save()}
      >
        Save
      </button>
    </SidePanel>
  );
}
