"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { UniverseEntityRow } from "@/data-access/audit-universe";
import {
  createUniverseEntity,
  syncBranchesToUniverse,
} from "@/actions/audit-universe/entities";
import {
  AUDIT_TYPES,
  AUDIT_TYPE_LABEL,
  ENTITY_TYPES,
  ENTITY_TYPE_LABEL,
  defaultAuditTypes,
  dueCalendar,
  evaluateCoverage,
  overdueAgainstRbi,
  type AuditType,
  type CoverageResult,
  type EntityType,
  type OverdueRow,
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
} from "../risk-register/ui";

export type UniverseView = "all" | "overdue" | "calendar";

export const COVERAGE_TONE: Record<CoverageResult["status"], Tone> = {
  OVERDUE: "destructive",
  NEVER_AUDITED: "warning",
  DUE_SOON: "warning",
  ON_TRACK: "success",
};
export const COVERAGE_WORD: Record<CoverageResult["status"], string> = {
  OVERDUE: "Overdue",
  NEVER_AUDITED: "Never audited",
  DUE_SOON: "Due soon",
  ON_TRACK: "On track",
};

interface Item {
  entity: UniverseEntityRow;
  coverageId: string;
}

function entityTypeLabel(t: string): string {
  return ENTITY_TYPE_LABEL[t as EntityType] ?? humanize(t);
}

function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function AuditUniverseView({
  entities,
  asOfIso,
  view,
  canManage,
}: {
  entities: UniverseEntityRow[];
  asOfIso: string;
  view: UniverseView;
  canManage: boolean;
}) {
  const router = useRouter();
  const statusLine = useStatusLine();
  const [typeFilter, setTypeFilter] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const asOf = React.useMemo(() => new Date(asOfIso), [asOfIso]);

  const visible = entities.filter(
    (e) => !typeFilter || e.entityType === typeFilter,
  );
  const active = visible.filter((e) => e.status === "ACTIVE");

  const evaluated: OverdueRow<Item>[] = active.flatMap((entity) =>
    entity.coverages.map((c) => ({
      item: { entity, coverageId: c.id },
      coverage: evaluateCoverage(
        {
          auditType: c.auditType,
          lastAuditDate: c.lastAuditDate,
          frequencyOverride: c.frequencyOverride,
        },
        entity.compositeScore,
        asOf,
      ),
    })),
  );
  const byCoverage = new Map(evaluated.map((r) => [r.item.coverageId, r]));
  const overdue = overdueAgainstRbi(evaluated);
  const overdueCount = evaluated.filter(
    (r) => r.coverage.status === "OVERDUE",
  ).length;

  async function sync() {
    setSyncing(true);
    const result = await syncBranchesToUniverse();
    setSyncing(false);
    if (!result.success) {
      statusLine.show(result.error, true);
      return;
    }
    statusLine.show(
      `Added ${result.data.created} branch${result.data.created === 1 ? "" : "es"}; ${result.data.skipped} already present.`,
    );
    router.refresh();
  }

  const tab = (v: UniverseView, label: string) =>
    view === v ? (
      <span className="text-[13px] font-medium" aria-current="page">
        {label}
      </span>
    ) : (
      <Link
        href={v === "all" ? "/audit-universe" : `/audit-universe?view=${v}`}
        className={LINK}
      >
        {label}
      </Link>
    );

  return (
    <div>
      <PageTitle
        title="Audit universe"
        meta={`${entities.length} auditable entities · ${overdueCount} audits overdue against RBI periodicity`}
      >
        <Link href="/risk-register" className={LINK}>
          Risk register
        </Link>
        {canManage && (
          <>
            <button
              type="button"
              className={BUTTON}
              disabled={syncing}
              onClick={() => void sync()}
            >
              Add branches
            </button>
            <button
              type="button"
              className={BUTTON}
              onClick={() => setAdding(true)}
            >
              Add entity
            </button>
          </>
        )}
      </PageTitle>

      <nav
        aria-label="Universe views"
        className="mb-3 flex flex-wrap items-center gap-4"
      >
        {tab("all", "All entities")}
        {tab("overdue", "Overdue vs RBI periodicity")}
        {tab("calendar", "Due calendar")}
        <label className="ml-auto text-[13px]">
          Entity type{" "}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="ml-1 rounded-[2px] border border-[color:hsl(var(--border-strong))] px-1 py-1 text-[13px]"
          >
            <option value="">All</option>
            {ENTITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {ENTITY_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
      </nav>

      {view === "all" && (
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <thead>
              <tr className={HEAD_ROW}>
                <th className={TH}>Entity</th>
                <th className={`${TH} text-right`}>Risk score</th>
                <th className={`${TH} text-right`}>Open risks</th>
                <th className={TH}>Audit coverage (RBI due)</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr className={ROW}>
                  <td
                    colSpan={4}
                    className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
                  >
                    No auditable entities yet.
                  </td>
                </tr>
              )}
              {visible.map((e) => (
                <tr key={e.id} className={ROW}>
                  <td className={TD}>
                    <Link href={`/audit-universe/${e.id}`} className={LINK}>
                      {e.name}
                    </Link>
                    <div className="mt-1 flex items-center gap-2">
                      <Tag tone="muted">{entityTypeLabel(e.entityType)}</Tag>
                      {e.status !== "ACTIVE" && (
                        <StateWord tone="muted">{humanize(e.status)}</StateWord>
                      )}
                    </div>
                  </td>
                  <td className={`${TD} text-right`}>
                    {formatScore5(e.compositeScore)}
                  </td>
                  <td className={`${TD} text-right`}>{e.openRiskCount}</td>
                  <td className={TD}>
                    {e.coverages.length === 0 && (
                      <StateWord tone="muted">No audit types</StateWord>
                    )}
                    <ul className="space-y-1">
                      {e.coverages.map((c) => {
                        const r = byCoverage.get(c.id);
                        return (
                          <li key={c.id} className="flex flex-wrap gap-x-2">
                            <span className="min-w-[130px]">
                              {AUDIT_TYPE_LABEL[c.auditType] ?? c.auditType}
                              {c.surpriseRequired ? " (surprise)" : ""}
                            </span>
                            <span className="min-w-[100px]">
                              {r ? formatDay(r.coverage.rbiDueDate) : "—"}
                            </span>
                            {r && (
                              <StateWord
                                tone={COVERAGE_TONE[r.coverage.status]}
                              >
                                {COVERAGE_WORD[r.coverage.status]}
                              </StateWord>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view === "overdue" && (
        <>
          <p className="mb-2 text-[13px] text-[color:hsl(var(--muted-foreground))]">
            Audits past the RBI-required periodicity, entities never audited,
            and plans whose periodicity is longer than RBI allows. RBIA
            periodicity follows the entity&apos;s risk score (12 / 18 / 24
            months); internal inspection 12 months; concurrent monthly; IS / EDP
            and statutory 12 months.
          </p>
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr className={HEAD_ROW}>
                  <th className={TH}>Entity</th>
                  <th className={TH}>Audit type</th>
                  <th className={TH}>Last audit</th>
                  <th className={`${TH} text-right`}>RBI periodicity</th>
                  <th className={TH}>RBI due</th>
                  <th className={`${TH} text-right`}>Days overdue</th>
                  <th className={TH}>Plan</th>
                </tr>
              </thead>
              <tbody>
                {overdue.length === 0 && (
                  <tr className={ROW}>
                    <td
                      colSpan={7}
                      className={`${TD} text-[color:hsl(var(--muted-foreground))]`}
                    >
                      Every active entity is within RBI periodicity.
                    </td>
                  </tr>
                )}
                {overdue.map(({ item, coverage }) => {
                  const c = item.entity.coverages.find(
                    (x) => x.id === item.coverageId,
                  );
                  return (
                    <tr key={item.coverageId} className={ROW}>
                      <td className={TD}>
                        <Link
                          href={`/audit-universe/${item.entity.id}`}
                          className={LINK}
                        >
                          {item.entity.name}
                        </Link>
                        <div className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
                          {entityTypeLabel(item.entity.entityType)}
                        </div>
                      </td>
                      <td className={TD}>
                        {AUDIT_TYPE_LABEL[coverage.auditType]}
                        <div>
                          <StateWord tone={COVERAGE_TONE[coverage.status]}>
                            {COVERAGE_WORD[coverage.status]}
                          </StateWord>
                        </div>
                      </td>
                      <td className={TD}>
                        {formatDay(c?.lastAuditDate ?? null)}
                      </td>
                      <td className={`${TD} text-right`}>
                        {coverage.requiredMonths} months
                      </td>
                      <td className={TD}>{formatDay(coverage.rbiDueDate)}</td>
                      <td className={`${TD} text-right`}>
                        {coverage.status === "OVERDUE"
                          ? coverage.daysPastRbiDue
                          : "—"}
                      </td>
                      <td className={TD}>
                        {coverage.plannedMonths} months
                        {coverage.planExceedsRbi && (
                          <div>
                            <StateWord tone="destructive">
                              Longer than RBI allows
                            </StateWord>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === "calendar" && (
        <div>
          {dueCalendar(evaluated, asOf, 12).map((bucket) => (
            <section key={bucket.month}>
              <SectionTitle>
                {monthLabel(bucket.month)}{" "}
                <span className="text-[13px] text-[color:hsl(var(--muted-foreground))] tabular-nums">
                  {bucket.items.length}
                </span>
              </SectionTitle>
              {bucket.items.length === 0 ? (
                <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
                  Nothing due.
                </p>
              ) : (
                <table className={TABLE}>
                  <tbody>
                    {bucket.items.map(({ item, coverage }) => (
                      <tr key={item.coverageId} className={ROW}>
                        <td className={`${TD} w-[120px]`}>
                          {formatDay(coverage.rbiDueDate)}
                        </td>
                        <td className={TD}>
                          <Link
                            href={`/audit-universe/${item.entity.id}`}
                            className={LINK}
                          >
                            {item.entity.name}
                          </Link>
                        </td>
                        <td className={TD}>
                          {AUDIT_TYPE_LABEL[coverage.auditType]}
                        </td>
                        <td className={TD}>
                          <StateWord tone={COVERAGE_TONE[coverage.status]}>
                            {COVERAGE_WORD[coverage.status]}
                          </StateWord>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          ))}
          <p className="mt-4 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
            Overdue audits sit in the current month. Never-audited coverage has
            no due date; see the overdue view. Scheduled events live in the{" "}
            <Link href="/calendar" className={LINK}>
              audit calendar
            </Link>
            .
          </p>
        </div>
      )}

      {adding && (
        <AddEntityPanel
          onClose={() => setAdding(false)}
          onStatus={statusLine.show}
        />
      )}
      {statusLine.node}
    </div>
  );
}

function AddEntityPanel({
  onClose,
  onStatus,
}: {
  onClose: () => void;
  onStatus: (text: string, error?: boolean) => void;
}) {
  const router = useRouter();
  const [entityType, setEntityType] =
    React.useState<EntityType>("HO_DEPARTMENT");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [score, setScore] = React.useState("");
  const [types, setTypes] = React.useState<AuditType[]>(
    defaultAuditTypes("HO_DEPARTMENT"),
  );
  const [saving, setSaving] = React.useState(false);

  function changeType(t: EntityType) {
    setEntityType(t);
    setTypes(defaultAuditTypes(t));
  }

  async function save() {
    setSaving(true);
    const recorded = score.trim() === "" ? null : Number(score);
    const result = await createUniverseEntity({
      entityType,
      name,
      description: description || null,
      recordedScore: recorded,
      auditTypes: types,
    });
    setSaving(false);
    if (!result.success) {
      onStatus(result.error, true);
      return;
    }
    onStatus(`Added ${name}.`);
    router.refresh();
    onClose();
  }

  return (
    <SidePanel label="Add auditable entity" onClose={onClose}>
      <label className={FIELD_LABEL}>
        Entity type
        <select
          value={entityType}
          onChange={(e) => changeType(e.target.value as EntityType)}
          className={FIELD_INPUT}
        >
          {ENTITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {ENTITY_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      {entityType === "BRANCH" && (
        <p className="mt-2 text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
          Branches are best added with Add branches, which links each to its RAM
          score and last audit.
        </p>
      )}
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
        Description (optional)
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={`${FIELD_INPUT} min-h-20`}
        />
      </label>
      <label className={FIELD_LABEL}>
        Risk score, 1–5 (optional)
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
      <fieldset className="mt-3">
        <legend className="text-[13px]">Audit types</legend>
        {AUDIT_TYPES.map((t) => (
          <label key={t} className="mt-1 flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={types.includes(t)}
              onChange={(e) =>
                setTypes((cur) =>
                  e.target.checked ? [...cur, t] : cur.filter((x) => x !== t),
                )
              }
            />
            {AUDIT_TYPE_LABEL[t]}
          </label>
        ))}
      </fieldset>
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
