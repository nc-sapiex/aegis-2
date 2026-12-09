"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  CoverageRow,
  UniverseEntityDetail,
} from "@/data-access/audit-universe";
import { updateUniverseEntity } from "@/actions/audit-universe/entities";
import {
  removeCoverage,
  saveCoverage,
} from "@/actions/audit-universe/coverage";
import {
  AUDIT_TYPES,
  AUDIT_TYPE_LABEL,
  ENTITY_STATUSES,
  ENTITY_TYPE_LABEL,
  defaultSurpriseRequired,
  evaluateCoverage,
  periodicityBasis,
  type AuditType,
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
  formatDay,
  formatScore5,
  humanize,
  toDateInput,
  useStatusLine,
} from "../risk-register/ui";
import { COVERAGE_TONE, COVERAGE_WORD } from "./audit-universe-view";

type Panel = "edit" | { coverage: AuditType } | null;

export function UniverseEntityView({
  entity,
  asOfIso,
  canManage,
}: {
  entity: UniverseEntityDetail;
  asOfIso: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const statusLine = useStatusLine();
  const [panel, setPanel] = React.useState<Panel>(null);
  const close = React.useCallback(() => setPanel(null), []);
  const asOf = new Date(asOfIso);

  const missingTypes = AUDIT_TYPES.filter(
    (t) => !entity.coverages.some((c) => c.auditType === t),
  );

  async function remove(coverageId: string) {
    const result = await removeCoverage({ coverageId });
    if (!result.success) {
      statusLine.show(result.error, true);
      return;
    }
    statusLine.show("Audit type removed.");
    router.refresh();
  }

  const editingType =
    panel && typeof panel === "object" ? panel.coverage : null;

  return (
    <div>
      <p className="mb-1 text-[13px]">
        <Link href="/audit-universe" className={LINK}>
          Audit universe
        </Link>
      </p>
      <PageTitle
        title={entity.name}
        meta={`${ENTITY_TYPE_LABEL[entity.entityType as EntityType] ?? humanize(entity.entityType)} · ${humanize(entity.status)} · risk score ${formatScore5(entity.compositeScore)}`}
      >
        {canManage && (
          <button
            type="button"
            className={BUTTON}
            onClick={() => setPanel("edit")}
          >
            Edit entity
          </button>
        )}
      </PageTitle>
      {entity.description && (
        <p className="max-w-[760px] text-[16px]">{entity.description}</p>
      )}
      <p className="mt-2 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
        Risk score is the worse of the{" "}
        {entity.entityType === "BRANCH" ? "branch RAM score" : "recorded score"}{" "}
        ({formatScore5(entity.baseScore)}) and the live risk register.
      </p>

      <SectionTitle>Audit coverage</SectionTitle>
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <thead>
            <tr className={HEAD_ROW}>
              <th className={TH}>Audit type</th>
              <th className={TH}>Last audit</th>
              <th className={`${TH} text-right`}>RBI periodicity</th>
              <th className={`${TH} text-right`}>Planned</th>
              <th className={TH}>RBI due</th>
              <th className={TH}>State</th>
              {canManage && <th className={TH} />}
            </tr>
          </thead>
          <tbody>
            {entity.coverages.length === 0 && (
              <tr className={ROW}>
                <td
                  colSpan={canManage ? 7 : 6}
                  className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
                >
                  No audit types assigned.
                </td>
              </tr>
            )}
            {entity.coverages.map((c) => {
              const r = evaluateCoverage(
                {
                  auditType: c.auditType,
                  lastAuditDate: c.lastAuditDate,
                  frequencyOverride: c.frequencyOverride,
                },
                entity.compositeScore,
                asOf,
              );
              return (
                <tr key={c.id} className={ROW}>
                  <td className={TD}>
                    {AUDIT_TYPE_LABEL[c.auditType]}
                    {c.surpriseRequired ? " (surprise)" : ""}
                    <div className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
                      {periodicityBasis(c.auditType)}
                    </div>
                  </td>
                  <td className={TD}>
                    {formatDay(c.lastAuditDate)}
                    {c.lastAuditRating && (
                      <div className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
                        {humanize(c.lastAuditRating)}
                      </div>
                    )}
                  </td>
                  <td className={`${TD} text-right`}>
                    {r.requiredMonths} months
                  </td>
                  <td className={`${TD} text-right`}>
                    {r.plannedMonths} months
                    {r.planExceedsRbi && (
                      <div>
                        <StateWord tone="destructive">
                          Longer than RBI allows
                        </StateWord>
                      </div>
                    )}
                  </td>
                  <td className={TD}>{formatDay(r.rbiDueDate)}</td>
                  <td className={TD}>
                    <StateWord tone={COVERAGE_TONE[r.status]}>
                      {COVERAGE_WORD[r.status]}
                    </StateWord>
                    {r.status === "OVERDUE" && (
                      <div className="text-[12.5px] text-[color:hsl(var(--muted-foreground))] tabular-nums">
                        {r.daysPastRbiDue} days
                      </div>
                    )}
                  </td>
                  {canManage && (
                    <td className={TD}>
                      <button
                        type="button"
                        className={LINK}
                        onClick={() => setPanel({ coverage: c.auditType })}
                      >
                        Edit
                      </button>{" "}
                      <button
                        type="button"
                        className={LINK}
                        onClick={() => void remove(c.id)}
                      >
                        Remove
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canManage && missingTypes.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-3 text-[13px]">
          Add audit type:
          {missingTypes.map((t) => (
            <button
              key={t}
              type="button"
              className={LINK}
              onClick={() => setPanel({ coverage: t })}
            >
              {AUDIT_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      )}

      <SectionTitle>Risks</SectionTitle>
      <table className={TABLE}>
        <thead>
          <tr className={HEAD_ROW}>
            <th className={TH}>Risk</th>
            <th className={TH}>Category</th>
            <th className={`${TH} text-right`}>Residual</th>
            <th className={TH}>Status</th>
          </tr>
        </thead>
        <tbody>
          {entity.risks.length === 0 && (
            <tr className={ROW}>
              <td
                colSpan={4}
                className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
              >
                No risks recorded against this entity.
              </td>
            </tr>
          )}
          {entity.risks.map((r) => (
            <tr key={r.id} className={ROW}>
              <td className={`${TD} max-w-[480px]`}>
                <Link href={`/risk-register/${r.id}`} className={LINK}>
                  {r.riskStatement}
                </Link>
              </td>
              <td className={TD}>{humanize(r.riskCategory)}</td>
              <td className={`${TD} text-right`}>
                {formatScore5(r.residualScore)}
              </td>
              <td className={TD}>{humanize(r.status)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {panel === "edit" && (
        <EditEntityPanel
          entity={entity}
          onClose={close}
          onStatus={statusLine.show}
        />
      )}
      {editingType && (
        <CoveragePanel
          entityId={entity.id}
          auditType={editingType}
          existing={entity.coverages.find((c) => c.auditType === editingType)}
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

function EditEntityPanel({
  entity,
  onClose,
  onStatus,
}: PanelProps & { entity: UniverseEntityDetail }) {
  const router = useRouter();
  const [name, setName] = React.useState(entity.name);
  const [description, setDescription] = React.useState(
    entity.description ?? "",
  );
  const [score, setScore] = React.useState(
    entity.recordedScore?.toString() ?? "",
  );
  const [status, setStatus] = React.useState(
    entity.status as (typeof ENTITY_STATUSES)[number],
  );
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    const result = await updateUniverseEntity({
      entityId: entity.id,
      name,
      description: description || null,
      recordedScore: score.trim() === "" ? null : Number(score),
      status,
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus("Saved.");
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label="Edit entity" onClose={onClose}>
      <label className={FIELD_LABEL}>
        Name
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <label className={FIELD_LABEL}>
        Description
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={`${FIELD_INPUT} min-h-20`}
        />
      </label>
      <label className={FIELD_LABEL}>
        Recorded risk score, 1–5
        <input
          type="number"
          min={1}
          max={5}
          step={0.1}
          value={score}
          onChange={(e) => setScore(e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <label className={FIELD_LABEL}>
        Status
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
          className={FIELD_INPUT}
        >
          {ENTITY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={`${BUTTON} mt-4`}
        disabled={saving || name.trim().length < 2}
        onClick={() => void save()}
      >
        Save
      </button>
    </SidePanel>
  );
}

function CoveragePanel({
  entityId,
  auditType,
  existing,
  onClose,
  onStatus,
}: PanelProps & {
  entityId: string;
  auditType: AuditType;
  existing?: CoverageRow;
}) {
  const router = useRouter();
  const [override, setOverride] = React.useState(
    existing?.frequencyOverride?.toString() ?? "",
  );
  const [surprise, setSurprise] = React.useState(
    existing?.surpriseRequired ?? defaultSurpriseRequired(auditType),
  );
  const [lastAudit, setLastAudit] = React.useState(
    toDateInput(existing?.lastAuditDate ?? null),
  );
  const [rating, setRating] = React.useState(existing?.lastAuditRating ?? "");
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    const result = await saveCoverage({
      entityId,
      auditType,
      frequencyOverride: override.trim() === "" ? null : Number(override),
      surpriseRequired: surprise,
      lastAuditDate: lastAudit || null,
      lastAuditRating: rating || null,
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus(`Saved ${AUDIT_TYPE_LABEL[auditType]} coverage.`);
    router.refresh();
    onClose();
  }

  return (
    <SidePanel
      label={`${AUDIT_TYPE_LABEL[auditType]} coverage`}
      onClose={onClose}
    >
      <p className="mt-2 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
        RBI basis: {periodicityBasis(auditType)}.
      </p>
      <label className={FIELD_LABEL}>
        Last completed audit
        <input
          type="date"
          value={lastAudit}
          onChange={(e) => setLastAudit(e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <label className={FIELD_LABEL}>
        Last audit rating (optional)
        <input
          type="text"
          value={rating}
          onChange={(e) => setRating(e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <label className={FIELD_LABEL}>
        Planned periodicity in months (blank = RBI requirement)
        <input
          type="number"
          min={1}
          max={60}
          step={1}
          value={override}
          onChange={(e) => setOverride(e.target.value)}
          className={FIELD_INPUT}
        />
      </label>
      <label className="mt-3 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={surprise}
          onChange={(e) => setSurprise(e.target.checked)}
        />
        Surprise character required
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
