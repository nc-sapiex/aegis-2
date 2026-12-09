"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  ApplicationOption,
  IsEngagementRow,
} from "@/data-access/is-audit";
import { CATEGORY_LABELS } from "@/lib/is-checklist-engine";
import { startChecklist } from "@/actions/is-audit/checklists";
import {
  BUTTON,
  CELL,
  FIELD_INPUT,
  FIELD_LABEL,
  HEADER_CELL,
  MUTED,
  PRIMARY_BUTTON,
  ROW,
  SidePanel,
  TABLE_HEAD,
  Tag,
  formatDay,
  formatPercent,
  useStatusLine,
} from "./shared";

export interface TemplateOption {
  code: string;
  name: string;
  category: string;
  itemCount: number;
}

export function ChecklistList({
  engagements,
  templates,
  applications,
  canManage,
}: {
  engagements: IsEngagementRow[];
  templates: TemplateOption[];
  applications: ApplicationOption[];
  canManage: boolean;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const [startFor, setStartFor] = React.useState<IsEngagementRow | null>(null);
  const [templateCode, setTemplateCode] = React.useState(
    templates[0]?.code ?? "",
  );
  const [applicationId, setApplicationId] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const closePanel = React.useCallback(() => setStartFor(null), []);

  async function start() {
    if (!startFor) return;
    setSaving(true);
    const result = await startChecklist({
      engagementId: startFor.id,
      templateCode,
      applicationId: applicationId || null,
    });
    setSaving(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    setStartFor(null);
    router.push(`/is-audit/checklists/${result.data.id}`);
  }

  if (engagements.length === 0) {
    return (
      <p
        className={`border-t border-[color:hsl(var(--foreground))] py-4 text-[13px] ${MUTED}`}
      >
        No IS / EDP engagements yet. Create one under Audit Execution with audit
        type “IS/EDP Audit”, then start checklists here.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      {engagements.map((e) => (
        <section key={e.id} aria-label={e.auditNumber ?? "IS engagement"}>
          <div className="flex items-end justify-between border-b border-[color:hsl(var(--foreground))] pb-1">
            <div>
              <h2 className="text-[17px]">
                {e.auditNumber ?? "IS / EDP engagement"}
              </h2>
              <p className={`text-[12.5px] ${MUTED}`}>
                {e.branchName ?? "Head office"} ·{" "}
                {e.status.toLowerCase().replace(/_/g, " ")}
                {e.periodFrom
                  ? ` · ${formatDay(e.periodFrom)} to ${formatDay(e.periodTo)}`
                  : ""}
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                className={PRIMARY_BUTTON}
                onClick={() => setStartFor(e)}
              >
                Start checklist
              </button>
            )}
          </div>
          {e.checklists.length === 0 ? (
            <p className={`py-3 text-[13px] ${MUTED}`}>
              No checklists started.
            </p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className={TABLE_HEAD}>
                  <th scope="col" className={HEADER_CELL}>
                    Checklist
                  </th>
                  <th scope="col" className={HEADER_CELL}>
                    Domain
                  </th>
                  <th scope="col" className={`${HEADER_CELL} text-right`}>
                    Answered
                  </th>
                  <th scope="col" className={`${HEADER_CELL} text-right`}>
                    Exceptions
                  </th>
                  <th scope="col" className={`${HEADER_CELL} text-right`}>
                    Compliance
                  </th>
                  <th scope="col" className={HEADER_CELL}>
                    Rating
                  </th>
                </tr>
              </thead>
              <tbody>
                {e.checklists.map((cl) => (
                  <tr key={cl.id} className={ROW}>
                    <td className={CELL}>
                      <Link
                        href={`/is-audit/checklists/${cl.id}`}
                        className="text-[color:hsl(var(--primary))] underline"
                      >
                        {cl.checklistName}
                      </Link>
                    </td>
                    <td className={`${CELL} ${MUTED}`}>
                      {CATEGORY_LABELS[cl.category] ?? cl.category}
                    </td>
                    <td className={`${CELL} text-right`}>
                      {cl.summary.answered} / {cl.summary.total}
                    </td>
                    <td className={`${CELL} text-right`}>
                      {cl.summary.exceptions}
                      {cl.summary.criticalExceptions > 0 && (
                        <span className="ml-1 text-[color:hsl(var(--destructive))]">
                          ({cl.summary.criticalExceptions} critical)
                        </span>
                      )}
                    </td>
                    <td className={`${CELL} text-right`}>
                      {formatPercent(cl.summary.complianceRate)}
                    </td>
                    <td className={CELL}>
                      {cl.overallRating ? (
                        <Tag value={cl.overallRating} />
                      ) : (
                        <span className={`text-[12.5px] ${MUTED}`}>
                          In progress
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}

      {startFor && (
        <SidePanel label="Start checklist" onClose={closePanel}>
          <p className={`mt-2 text-[13px] ${MUTED}`}>
            {startFor.auditNumber ?? "IS / EDP engagement"}
          </p>
          <label htmlFor="cl-template" className={FIELD_LABEL}>
            Checklist
            <select
              id="cl-template"
              className={FIELD_INPUT}
              value={templateCode}
              onChange={(ev) => setTemplateCode(ev.target.value)}
            >
              {templates.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name} ({t.itemCount} controls)
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="cl-app" className={FIELD_LABEL}>
            Application under review
            <select
              id="cl-app"
              className={FIELD_INPUT}
              value={applicationId}
              onChange={(ev) => setApplicationId(ev.target.value)}
            >
              <option value="">None (bank-wide)</option>
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.appName}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={saving || !templateCode}
              onClick={() => void start()}
            >
              {saving ? "Starting…" : "Start"}
            </button>
            <button type="button" className={BUTTON} onClick={closePanel}>
              Cancel
            </button>
          </div>
        </SidePanel>
      )}
      {status.node}
    </div>
  );
}
