/**
 * Shapes regulatory paras into ATR export rows, shared by the XLSX and PDF
 * renderers (SDD M19). Pure: rows and `asOf` in, display strings out.
 */

import { atrStatusLabel } from "./atr-state-machine";
import { ageingBandLabel, computeAgeing } from "./regulatory-ageing-engine";
import {
  departmentLabel,
  paraActionStatusLabel,
  riskCategoryLabel,
  sourceLabel,
} from "./regulatory-hub";

/** "09 Dec 2026" for a calendar date stored at UTC midnight. */
export function formatCalendarDate(date: Date | null | undefined): string {
  if (!date) return "";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export interface AtrExportSourceRow {
  source: string;
  referenceNo: string;
  paraNo: string | null;
  riskCategory: string | null;
  severity: string;
  description: string;
  dateReceived: Date;
  responseDueDate: Date | null;
  atrStatus: string;
  atrText: string | null;
  atrApprovedAt: Date | null;
  submittedAt: Date | null;
  submissionReference: string | null;
  acceptedAt: Date | null;
  rbiComments: string | null;
  paraActions: {
    description: string;
    ownerDepartment: string | null;
    status: string;
    targetDate: Date | null;
    ownerBranch: { name: string } | null;
    ownerUser: { name: string } | null;
  }[];
}

export interface AtrExportRecord {
  source: string;
  referenceNo: string;
  paraNo: string;
  riskCategory: string;
  severity: string;
  observation: string;
  dateReceived: string;
  responseDueDate: string;
  ageDays: number;
  ageingBand: string;
  overdue: string;
  atrStatus: string;
  actionTaken: string;
  actions: string;
  caeApprovedOn: string;
  submittedOn: string;
  submissionReference: string;
  acceptedOn: string;
  authorityComments: string;
}

export const ATR_EXPORT_COLUMNS: {
  header: string;
  key: keyof AtrExportRecord;
  width: number;
}[] = [
  { header: "Source", key: "source", width: 18 },
  { header: "Reference", key: "referenceNo", width: 22 },
  { header: "Para", key: "paraNo", width: 8 },
  { header: "Risk category", key: "riskCategory", width: 16 },
  { header: "Severity", key: "severity", width: 11 },
  { header: "Observation", key: "observation", width: 50 },
  { header: "Received", key: "dateReceived", width: 13 },
  { header: "Response due", key: "responseDueDate", width: 13 },
  { header: "Age (days)", key: "ageDays", width: 10 },
  { header: "Ageing band", key: "ageingBand", width: 14 },
  { header: "Overdue", key: "overdue", width: 9 },
  { header: "ATR status", key: "atrStatus", width: 16 },
  { header: "Action taken (ATR)", key: "actionTaken", width: 50 },
  { header: "Actions and owners", key: "actions", width: 45 },
  { header: "CAE approved", key: "caeApprovedOn", width: 13 },
  { header: "Submitted", key: "submittedOn", width: 13 },
  { header: "Submission ref", key: "submissionReference", width: 20 },
  { header: "Accepted", key: "acceptedOn", width: 13 },
  { header: "Authority comments", key: "authorityComments", width: 40 },
];

export function describeParaAction(
  a: AtrExportSourceRow["paraActions"][number],
): string {
  const owner = [
    departmentLabel(a.ownerDepartment),
    a.ownerBranch?.name,
    a.ownerUser?.name,
  ]
    .filter(Boolean)
    .join(" / ");
  const meta = [
    paraActionStatusLabel(a.status),
    a.targetDate ? `target ${formatCalendarDate(a.targetDate)}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return `${owner ? `${owner}: ` : ""}${a.description} (${meta})`;
}

export function buildAtrExportRecords(
  rows: AtrExportSourceRow[],
  asOf: Date,
): AtrExportRecord[] {
  return rows.map((r) => {
    const ageing = computeAgeing(r, asOf);
    return {
      source: sourceLabel(r.source),
      referenceNo: r.referenceNo,
      paraNo: r.paraNo ?? "",
      riskCategory: riskCategoryLabel(r.riskCategory),
      severity: r.severity,
      observation: r.description,
      dateReceived: formatCalendarDate(r.dateReceived),
      responseDueDate: formatCalendarDate(r.responseDueDate),
      ageDays: ageing.ageDays,
      ageingBand: ageingBandLabel(ageing.band),
      overdue: ageing.overdue ? `${ageing.daysOverdue} days` : "",
      atrStatus: atrStatusLabel(r.atrStatus),
      actionTaken: r.atrText ?? "",
      actions: r.paraActions.map(describeParaAction).join("\n"),
      caeApprovedOn: formatCalendarDate(r.atrApprovedAt),
      submittedOn: formatCalendarDate(r.submittedAt),
      submissionReference: r.submissionReference ?? "",
      acceptedOn: formatCalendarDate(r.acceptedAt),
      authorityComments: r.rbiComments ?? "",
    };
  });
}
