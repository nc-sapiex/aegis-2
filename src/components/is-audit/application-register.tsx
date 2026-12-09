"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ApplicationRow } from "@/data-access/is-audit";
import {
  APPLICATION_TYPES,
  APPLICATION_TYPE_LABELS,
  CRITICALITIES,
  DATA_CLASSIFICATIONS,
  HOSTING_LABELS,
  HOSTING_TYPES,
  type ApplicationType,
  type HostingType,
} from "@/lib/is-risk-engine";
import {
  saveApplication,
  setApplicationActive,
} from "@/actions/is-audit/applications";
import type { ApplicationInput } from "@/actions/is-audit/schemas";
import {
  BUTTON,
  CELL,
  FIELD_INPUT,
  FIELD_LABEL,
  HEADER_CELL,
  LINK_BUTTON,
  MUTED,
  PRIMARY_BUTTON,
  ROW,
  SidePanel,
  TABLE_HEAD,
  Tag,
  formatDay,
  toDateInput,
  useStatusLine,
} from "./shared";

type Draft = {
  id?: string;
  appName: string;
  appType: ApplicationType;
  vendor: string;
  version: string;
  hostingType: HostingType;
  criticality: (typeof CRITICALITIES)[number];
  dataClassification: (typeof DATA_CLASSIFICATIONS)[number] | "";
  internetFacing: boolean;
  visitorialRights: boolean;
  slaRef: string;
  lastIsAuditDate: string;
  description: string;
};

const EMPTY: Draft = {
  appName: "",
  appType: "CBS",
  vendor: "",
  version: "",
  hostingType: "ON_PREMISE",
  criticality: "HIGH",
  dataClassification: "CONFIDENTIAL",
  internetFacing: false,
  visitorialRights: false,
  slaRef: "",
  lastIsAuditDate: "",
  description: "",
};

function toDraft(app: ApplicationRow): Draft {
  return {
    id: app.id,
    appName: app.appName,
    appType: app.appType as ApplicationType,
    vendor: app.vendor ?? "",
    version: app.version ?? "",
    hostingType: app.hostingType as HostingType,
    criticality: app.criticality as Draft["criticality"],
    dataClassification: (app.dataClassification ??
      "") as Draft["dataClassification"],
    internetFacing: app.internetFacing,
    visitorialRights: app.visitorialRights,
    slaRef: app.slaRef ?? "",
    lastIsAuditDate: toDateInput(app.lastIsAuditDate),
    description: app.description ?? "",
  };
}

export function ApplicationRegister({
  applications,
  canManage,
}: {
  applications: ApplicationRow[];
  canManage: boolean;
}) {
  const router = useRouter();
  const status = useStatusLine();
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [showRetired, setShowRetired] = React.useState(false);
  const closePanel = React.useCallback(() => setDraft(null), []);

  const visible = applications.filter((a) => showRetired || a.isActive);

  async function save() {
    if (!draft) return;
    setSaving(true);
    const input: ApplicationInput = {
      ...draft,
      dataClassification: draft.dataClassification || null,
    };
    const result = await saveApplication(input);
    setSaving(false);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(draft.id ? "Saved." : `Added ${draft.appName}.`);
    setDraft(null);
    router.refresh();
  }

  async function toggleActive(app: ApplicationRow) {
    const result = await setApplicationActive(app.id, !app.isActive);
    if (!result.success) {
      status.show(result.error, "error");
      return;
    }
    status.show(app.isActive ? "Retired." : "Restored.");
    router.refresh();
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className={`text-[13px] ${MUTED}`}>
          {applications.filter((a) => a.isActive).length} applications in use.
          Risk score 0–100 from criticality, data, exposure, audit and DR
          recency, and open exceptions.
        </p>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={showRetired}
              onChange={(e) => setShowRetired(e.target.checked)}
            />
            Show retired
          </label>
          {canManage && (
            <button
              type="button"
              className={PRIMARY_BUTTON}
              onClick={() => setDraft({ ...EMPTY })}
            >
              Add application
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <p
          className={`border-t border-[color:hsl(var(--foreground))] py-4 text-[13px] ${MUTED}`}
        >
          No applications recorded yet. Start with the core banking system, then
          delivery channels (internet and mobile banking, UPI, ATM switch) and
          email.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className={TABLE_HEAD}>
                <th scope="col" className={HEADER_CELL}>
                  Application
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Criticality
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Data
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Vendor · hosting
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Last IS audit
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Last DR test
                </th>
                <th scope="col" className={`${HEADER_CELL} text-right`}>
                  Risk
                </th>
                {canManage && (
                  <th scope="col" className={HEADER_CELL}>
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {visible.map((app) => (
                <tr key={app.id} className={ROW}>
                  <td className={CELL}>
                    <div className="text-[14px]">{app.appName}</div>
                    <div className={`text-[12.5px] ${MUTED}`}>
                      {APPLICATION_TYPE_LABELS[
                        app.appType as ApplicationType
                      ] ?? app.appType}
                      {app.version ? ` · v${app.version}` : ""}
                      {app.internetFacing ? " · internet facing" : ""}
                      {!app.isActive ? " · retired" : ""}
                    </div>
                  </td>
                  <td className={CELL}>
                    <Tag value={app.criticality} />
                  </td>
                  <td className={`${CELL} ${MUTED}`}>
                    {app.dataClassification?.toLowerCase() ?? "—"}
                  </td>
                  <td className={CELL}>
                    <div>{app.vendor ?? "In-house"}</div>
                    <div className={`text-[12.5px] ${MUTED}`}>
                      {HOSTING_LABELS[app.hostingType as HostingType] ??
                        app.hostingType}
                      {app.vendor && !app.visitorialRights
                        ? " · no visitorial-rights clause"
                        : ""}
                    </div>
                  </td>
                  <td className={CELL}>
                    <div>{formatDay(app.lastIsAuditDate)}</div>
                    {app.nextIsAuditDue && (
                      <div className={`text-[12.5px] ${MUTED}`}>
                        next due {formatDay(app.nextIsAuditDue)}
                      </div>
                    )}
                  </td>
                  <td className={CELL}>{formatDay(app.lastDrTestDate)}</td>
                  <td className={`${CELL} text-right`}>
                    <div
                      className="text-[16px]"
                      title={app.risk.factors
                        .map((f) => `${f.label}: +${f.points}`)
                        .join("\n")}
                    >
                      {app.risk.score}
                    </div>
                    <Tag value={app.risk.band} />
                  </td>
                  {canManage && (
                    <td className={`${CELL} whitespace-nowrap`}>
                      <button
                        type="button"
                        className={LINK_BUTTON}
                        onClick={() => setDraft(toDraft(app))}
                      >
                        Edit
                      </button>{" "}
                      <button
                        type="button"
                        className={`${LINK_BUTTON} ml-2`}
                        onClick={() => void toggleActive(app)}
                      >
                        {app.isActive ? "Retire" : "Restore"}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {draft && (
        <SidePanel
          label={draft.id ? `Edit ${draft.appName}` : "Add application"}
          onClose={closePanel}
        >
          <label htmlFor="app-name" className={FIELD_LABEL}>
            Name
            <input
              id="app-name"
              className={FIELD_INPUT}
              value={draft.appName}
              onChange={(e) => set("appName", e.target.value)}
            />
          </label>
          <label htmlFor="app-type" className={FIELD_LABEL}>
            Type
            <select
              id="app-type"
              className={FIELD_INPUT}
              value={draft.appType}
              onChange={(e) =>
                set("appType", e.target.value as ApplicationType)
              }
            >
              {APPLICATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {APPLICATION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="app-criticality" className={FIELD_LABEL}>
              Criticality
              <select
                id="app-criticality"
                className={FIELD_INPUT}
                value={draft.criticality}
                onChange={(e) =>
                  set("criticality", e.target.value as Draft["criticality"])
                }
              >
                {CRITICALITIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0) + c.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="app-data" className={FIELD_LABEL}>
              Data classification
              <select
                id="app-data"
                className={FIELD_INPUT}
                value={draft.dataClassification}
                onChange={(e) =>
                  set(
                    "dataClassification",
                    e.target.value as Draft["dataClassification"],
                  )
                }
              >
                <option value="">Not recorded</option>
                {DATA_CLASSIFICATIONS.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0) + c.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="app-vendor" className={FIELD_LABEL}>
              Vendor
              <input
                id="app-vendor"
                className={FIELD_INPUT}
                value={draft.vendor}
                onChange={(e) => set("vendor", e.target.value)}
              />
            </label>
            <label htmlFor="app-version" className={FIELD_LABEL}>
              Version deployed
              <input
                id="app-version"
                className={FIELD_INPUT}
                value={draft.version}
                onChange={(e) => set("version", e.target.value)}
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="app-hosting" className={FIELD_LABEL}>
              Hosting
              <select
                id="app-hosting"
                className={FIELD_INPUT}
                value={draft.hostingType}
                onChange={(e) =>
                  set("hostingType", e.target.value as HostingType)
                }
              >
                {HOSTING_TYPES.map((h) => (
                  <option key={h} value={h}>
                    {HOSTING_LABELS[h]}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="app-sla" className={FIELD_LABEL}>
              SLA reference
              <input
                id="app-sla"
                className={FIELD_INPUT}
                value={draft.slaRef}
                onChange={(e) => set("slaRef", e.target.value)}
              />
            </label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={draft.internetFacing}
              onChange={(e) => set("internetFacing", e.target.checked)}
            />
            Reachable from the internet
          </label>
          <label className="mt-2 flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={draft.visitorialRights}
              onChange={(e) => set("visitorialRights", e.target.checked)}
            />
            Vendor contract carries the RBI visitorial-rights clause
          </label>
          <label htmlFor="app-last-audit" className={FIELD_LABEL}>
            Last IS audit
            <input
              id="app-last-audit"
              type="date"
              className={FIELD_INPUT}
              value={draft.lastIsAuditDate}
              onChange={(e) => set("lastIsAuditDate", e.target.value)}
            />
          </label>
          <label htmlFor="app-description" className={FIELD_LABEL}>
            Notes
            <textarea
              id="app-description"
              rows={3}
              className={FIELD_INPUT}
              value={draft.description}
              onChange={(e) => set("description", e.target.value)}
            />
          </label>
          <p className={`mt-3 text-[12.5px] ${MUTED}`}>
            The last DR test date comes from conducted DR drills.
          </p>
          <div className="mt-4 flex gap-3">
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={saving || draft.appName.trim().length < 2}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save"}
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
