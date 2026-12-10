import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { getGapAnalysis } from "@/data-access/is-audit";
import { CATEGORY_LABELS, type GapRow } from "@/lib/is-checklist-engine";
import { IsAuditHeader } from "@/components/is-audit/is-audit-header";

const HEADER_CELL =
  "py-2 pr-3 text-left text-[12px] font-normal uppercase tracking-[0.06em] text-[color:hsl(var(--muted-foreground))]";
const NUM_HEADER = `${HEADER_CELL} text-right`;
const CELL = "py-2 pr-3 align-top text-[13px]";
const NUM = `${CELL} text-right`;
const MUTED = "text-[color:hsl(var(--muted-foreground))]";
const RED = "text-[color:hsl(var(--destructive))]";

function percent(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

function GapTable({ caption, rows }: { caption: string; rows: GapRow[] }) {
  return (
    <section aria-label={caption} className="space-y-2">
      <h2 className="text-[17px]">{caption}</h2>
      {rows.length === 0 ? (
        <p
          className={`border-t border-[color:hsl(var(--foreground))] py-3 text-[13px] ${MUTED}`}
        >
          No checklists answered yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[color:hsl(var(--foreground))]">
                <th scope="col" className={HEADER_CELL}>
                  {caption.includes("domain") ? "Domain" : "Application"}
                </th>
                <th scope="col" className={NUM_HEADER}>
                  Checklists
                </th>
                <th scope="col" className={NUM_HEADER}>
                  Controls tested
                </th>
                <th scope="col" className={NUM_HEADER}>
                  Non-compliant
                </th>
                <th scope="col" className={NUM_HEADER}>
                  Partial
                </th>
                <th scope="col" className={NUM_HEADER}>
                  Critical
                </th>
                <th scope="col" className={NUM_HEADER}>
                  High
                </th>
                <th scope="col" className={NUM_HEADER}>
                  Raised
                </th>
                <th scope="col" className={NUM_HEADER}>
                  Compliance
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.key}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={CELL}>{r.label}</td>
                  <td className={NUM}>{r.checklists}</td>
                  <td className={NUM}>{r.applicable}</td>
                  <td className={`${NUM} ${r.nonCompliant > 0 ? RED : ""}`}>
                    {r.nonCompliant}
                  </td>
                  <td className={NUM}>{r.partial}</td>
                  <td className={`${NUM} ${r.critical > 0 ? RED : ""}`}>
                    {r.critical}
                  </td>
                  <td className={NUM}>{r.high}</td>
                  <td className={NUM}>
                    {r.raised} / {r.exceptions}
                  </td>
                  <td className={NUM}>{percent(r.complianceRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function IsAuditGapAnalysisPage() {
  const session = await requirePermission("is_audit:read");
  await requireFeature(MODULE_FLAGS.isAudit);
  const gap = await getGapAnalysis(session.user.tenantId);

  return (
    <div className="space-y-8">
      <IsAuditHeader
        title="IS gap analysis"
        description="Checklist exceptions by control domain and by application, worst first."
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px]">
          {gap.totals.exceptions} exceptions across {gap.totals.checklists}{" "}
          checklists · {gap.totals.critical} on critical controls · overall
          compliance {percent(gap.totals.complianceRate)}
        </p>
        <a
          href="/api/reports/gap-analysis"
          className="rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px]"
        >
          Download XLSX
        </a>
      </div>

      <GapTable caption="Exceptions by domain" rows={gap.byDomain} />
      <GapTable caption="Exceptions by application" rows={gap.byApplication} />

      <section aria-label="Exception register" className="space-y-2">
        <h2 className="text-[17px]">Exception register</h2>
        {gap.exceptions.length === 0 ? (
          <p
            className={`border-t border-[color:hsl(var(--foreground))] py-3 text-[13px] ${MUTED}`}
          >
            No exceptions recorded.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-[color:hsl(var(--foreground))]">
                  <th scope="col" className={HEADER_CELL}>
                    Control
                  </th>
                  <th scope="col" className={HEADER_CELL}>
                    Domain · application
                  </th>
                  <th scope="col" className={HEADER_CELL}>
                    Finding
                  </th>
                  <th scope="col" className={HEADER_CELL}>
                    Observation
                  </th>
                </tr>
              </thead>
              <tbody>
                {gap.exceptions.map((e) => (
                  <tr
                    key={`${e.checklistId}-${e.code}`}
                    className="border-b border-[color:hsl(var(--border))]"
                  >
                    <td className={CELL}>
                      <div>
                        {e.code}{" "}
                        <span
                          className={`ml-1 rounded-[2px] border px-1.5 py-0.5 text-[11px] tracking-[0.06em] uppercase ${
                            e.riskLevel === "CRITICAL"
                              ? "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]"
                              : "border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--muted-foreground))]"
                          }`}
                        >
                          {e.riskLevel.toLowerCase()}
                        </span>
                      </div>
                      <div className="mt-1 max-w-[46ch]">{e.question}</div>
                    </td>
                    <td className={`${CELL} ${MUTED}`}>
                      {CATEGORY_LABELS[e.category] ?? e.category}
                      <br />
                      {e.applicationName ?? "Bank-wide"}
                      {e.engagementNumber ? ` · ${e.engagementNumber}` : ""}
                    </td>
                    <td className={CELL}>
                      <div
                        className={`text-[11px] tracking-[0.06em] uppercase ${
                          e.response === "NON_COMPLIANT"
                            ? RED
                            : "text-[color:hsl(var(--warning))]"
                        }`}
                      >
                        {e.response === "NON_COMPLIANT"
                          ? "Non-compliant"
                          : "Partial"}
                      </div>
                      <div className="max-w-[46ch]">{e.remarks ?? "—"}</div>
                    </td>
                    <td className={CELL}>
                      {e.observationId ? (
                        <Link
                          href={`/findings/${e.observationId}`}
                          className="text-[color:hsl(var(--primary))] underline"
                        >
                          Open
                        </Link>
                      ) : (
                        <Link
                          href={`/is-audit/checklists/${e.checklistId}`}
                          className={`${MUTED} underline`}
                        >
                          Not raised
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
