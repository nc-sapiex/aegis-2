"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { CaRuleRow } from "@/data-access/continuous-auditing";
import {
  installCaRulePack,
  saveCaRule,
  toggleCaRule,
} from "@/actions/continuous-auditing/rules";
import { runCaRulesNow } from "@/actions/continuous-auditing/run-rules";
import type { SaveCaRuleInput } from "@/actions/continuous-auditing/schemas";
import { SeverityTag, SidePanel, useStatusLine } from "./ca-ui";
import {
  BUTTON,
  CELL,
  FIELD_INPUT,
  FIELD_LABEL,
  HEADER_CELL,
  MUTED,
  PRIMARY_BUTTON,
} from "./ca-styles";

export type PackSummary = {
  code: string;
  name: string;
  ruleCount: number;
  installedCount: number;
};

const CATEGORIES = [
  ["CREDIT", "Credit"],
  ["CASH", "Cash"],
  ["KYC_AML", "KYC/AML"],
  ["NPA", "NPA early warning"],
  ["OPERATIONAL", "Operational"],
  ["STAFF", "Staff"],
] as const;
const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

type Draft = {
  id?: string;
  code: string;
  name: string;
  description: string;
  category: SaveCaRuleInput["category"];
  domain: SaveCaRuleInput["domain"];
  severity: SaveCaRuleInput["severity"];
  isActive: boolean;
  definition: string;
};

const NEW_RULE: Draft = {
  code: "",
  name: "",
  description: "",
  category: "OPERATIONAL",
  domain: "GL",
  severity: "MEDIUM",
  isActive: true,
  definition: JSON.stringify(
    {
      kind: "row",
      when: { op: "gt", field: "amount", value: 100000 },
    },
    null,
    2,
  ),
};

export function RuleManager({
  rules,
  packs,
  domains,
  canManage,
}: {
  rules: CaRuleRow[];
  packs: PackSummary[];
  domains: { value: string; label: string }[];
  canManage: boolean;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const [busy, setBusy] = React.useState(false);
  const [draft, setDraft] = React.useState<Draft | null>(null);

  async function act(
    fn: () => Promise<
      { success: true; data: unknown } | { success: false; error: string }
    >,
    ok: string,
  ) {
    setBusy(true);
    const result = await fn();
    setBusy(false);
    if (!result.success) {
      status.show(result.error, "error");
      return false;
    }
    status.show(ok);
    router.refresh();
    return true;
  }

  async function runNow() {
    setBusy(true);
    const result = await runCaRulesNow();
    setBusy(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(
      `Ran ${result.data.rulesEvaluated} rules: ${result.data.exceptionsCreated} new exceptions.`,
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {canManage && (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={busy}
            onClick={() => void runNow()}
          >
            Run rules now
          </button>
          <button
            type="button"
            className={BUTTON}
            onClick={() => setDraft({ ...NEW_RULE })}
          >
            New rule
          </button>
        </div>
      )}

      <section aria-labelledby="ca-packs-heading">
        <h2 id="ca-packs-heading" className="text-[17px]">
          Rule packs
        </h2>
        <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
          <thead className="border-b border-[color:hsl(var(--foreground))]">
            <tr>
              <th className={HEADER_CELL}>Pack</th>
              <th className={HEADER_CELL}>Rules</th>
              <th className={HEADER_CELL}>Installed</th>
              <th className={HEADER_CELL}>
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {packs.map((p) => (
              <tr
                key={p.code}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className={CELL}>{p.name}</td>
                <td className={`${CELL} tabular-nums`}>{p.ruleCount}</td>
                <td className={`${CELL} tabular-nums`}>{p.installedCount}</td>
                <td className={`${CELL} text-right`}>
                  {canManage && (
                    <button
                      type="button"
                      className={BUTTON}
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => installCaRulePack(p.code),
                          `${p.name} installed.`,
                        )
                      }
                    >
                      {p.installedCount === 0 ? "Install" : "Update"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="ca-rules-heading">
        <h2 id="ca-rules-heading" className="text-[17px]">
          Rules
        </h2>
        {rules.length === 0 ? (
          <p className={`mt-2 text-[13px] ${MUTED}`}>
            No rules yet. Install a pack above or write a bank rule.
          </p>
        ) : (
          <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
            <thead className="border-b border-[color:hsl(var(--foreground))]">
              <tr>
                <th className={HEADER_CELL}>Code</th>
                <th className={HEADER_CELL}>Rule</th>
                <th className={HEADER_CELL}>Data</th>
                <th className={HEADER_CELL}>Severity</th>
                <th className={HEADER_CELL}>Open</th>
                <th className={HEADER_CELL}>On</th>
                <th className={HEADER_CELL}>
                  <span className="sr-only">Edit</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={`${CELL} tabular-nums`}>{r.code}</td>
                  <td className={CELL}>
                    {r.name}
                    {r.description && (
                      <p className={`text-[12.5px] ${MUTED}`}>
                        {r.description}
                      </p>
                    )}
                  </td>
                  <td className={CELL}>
                    {domains.find((d) => d.value === r.domain)?.label ??
                      r.domain}
                  </td>
                  <td className={CELL}>
                    <SeverityTag severity={r.severity} />
                  </td>
                  <td className={`${CELL} tabular-nums`}>{r.openExceptions}</td>
                  <td className={CELL}>
                    <input
                      type="checkbox"
                      aria-label={`${r.code} on`}
                      checked={r.isActive}
                      disabled={!canManage || busy}
                      onChange={(e) =>
                        void act(
                          () => toggleCaRule(r.id, e.target.checked),
                          `${r.code} ${e.target.checked ? "on" : "off"}.`,
                        )
                      }
                    />
                  </td>
                  <td className={`${CELL} text-right`}>
                    {canManage && (
                      <button
                        type="button"
                        className="text-[13px] text-[color:hsl(var(--primary))] underline"
                        onClick={() =>
                          setDraft({
                            id: r.id,
                            code: r.code,
                            name: r.name,
                            description: r.description ?? "",
                            category: r.category as Draft["category"],
                            domain: r.domain,
                            severity: r.severity,
                            isActive: r.isActive,
                            definition: JSON.stringify(r.definition, null, 2),
                          })
                        }
                      >
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {draft && (
        <SidePanel
          label={draft.id ? `Edit ${draft.code}` : "New rule"}
          onClose={() => setDraft(null)}
        >
          <div className="mt-3 space-y-3">
            <label className={FIELD_LABEL}>
              Code
              <input
                className={FIELD_INPUT}
                value={draft.code}
                onChange={(e) =>
                  setDraft({ ...draft, code: e.target.value.toUpperCase() })
                }
              />
            </label>
            <label className={FIELD_LABEL}>
              Name
              <input
                className={FIELD_INPUT}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label className={FIELD_LABEL}>
              Description
              <textarea
                className={`${FIELD_INPUT} min-h-16`}
                value={draft.description}
                onChange={(e) =>
                  setDraft({ ...draft, description: e.target.value })
                }
              />
            </label>
            <div className="grid grid-cols-3 gap-3">
              <label className={FIELD_LABEL}>
                Category
                <select
                  className={FIELD_INPUT}
                  value={draft.category}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      category: e.target.value as Draft["category"],
                    })
                  }
                >
                  {CATEGORIES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className={FIELD_LABEL}>
                Data
                <select
                  className={FIELD_INPUT}
                  value={draft.domain}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      domain: e.target.value as Draft["domain"],
                    })
                  }
                >
                  {domains.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={FIELD_LABEL}>
                Severity
                <select
                  className={FIELD_INPUT}
                  value={draft.severity}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      severity: e.target.value as Draft["severity"],
                    })
                  }
                >
                  {SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0) + s.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) =>
                  setDraft({ ...draft, isActive: e.target.checked })
                }
              />
              Rule is on
            </label>
            <label className={FIELD_LABEL}>
              Definition
              <textarea
                className={`${FIELD_INPUT} min-h-64 tabular-nums`}
                spellCheck={false}
                value={draft.definition}
                onChange={(e) =>
                  setDraft({ ...draft, definition: e.target.value })
                }
              />
            </label>
            <p className={`text-[12.5px] ${MUTED}`}>
              Kinds: row (flag rows meeting a condition), duplicate (rows
              sharing key fields), split (same-day amounts each under a
              threshold that together reach it). Conditions: eq, neq, gt, gte,
              lt, lte (value or valueField), in, notIn, between, blank,
              notBlank, dateGap, roundAmount, afterHours, inLookup, notInLookup,
              all, any, not. Field names are the column keys listed on the Data
              sources page.
            </p>
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={busy}
              onClick={() =>
                void act(
                  () =>
                    saveCaRule({
                      id: draft.id,
                      code: draft.code,
                      name: draft.name,
                      description: draft.description || undefined,
                      category: draft.category,
                      domain: draft.domain,
                      severity: draft.severity,
                      isActive: draft.isActive,
                      definition: draft.definition,
                    }),
                  "Rule saved.",
                ).then((ok) => {
                  if (ok) setDraft(null);
                })
              }
            >
              Save rule
            </button>
          </div>
        </SidePanel>
      )}
      {status.node}
    </div>
  );
}
