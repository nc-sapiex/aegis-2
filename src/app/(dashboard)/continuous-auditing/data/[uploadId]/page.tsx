import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { getCaUpload } from "@/data-access/continuous-auditing";
import { CA_DOMAIN_SCHEMAS } from "@/lib/ca-data-schemas";
import { formatDate } from "@/lib/utils";
import { CaSubnav } from "@/components/continuous-auditing/ca-ui";
import {
  CELL,
  HEADER_CELL,
  MUTED,
} from "@/components/continuous-auditing/ca-styles";

const ISSUE_LABEL = {
  missing: "Missing",
  invalid: "Invalid",
  duplicate: "Duplicate",
} as const;

export default async function CaUploadReportPage({
  params,
}: {
  params: Promise<{ uploadId: string }>;
}) {
  const session = await requirePermission("ca:read");
  await requireFeature(MODULE_FLAGS.continuousAuditing);
  const { uploadId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(uploadId)) notFound();
  const upload = await getCaUpload(session.user.tenantId, uploadId);
  if (!upload) notFound();

  const schema = CA_DOMAIN_SCHEMAS[upload.domain];
  const r = upload.report;
  const label = (key: string) =>
    schema.columns.find((c) => c.key === key)?.label ?? key;
  const columnRows = Object.entries(r.columnIssues ?? {}).filter(
    ([, v]) => v.missing > 0 || v.invalid > 0,
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[27px]">Data quality report</h1>
        <p className={`text-[13px] ${MUTED}`}>
          {schema.label} · {upload.fileName} · data as of{" "}
          {formatDate(upload.asOfDate)} · uploaded{" "}
          {formatDate(upload.createdAt)}
          {upload.uploadedBy ? ` by ${upload.uploadedBy}` : ""}
        </p>
      </header>
      <CaSubnav />
      <Link
        href="/continuous-auditing/data"
        className="text-[13px] text-[color:hsl(var(--primary))] underline"
      >
        All uploads
      </Link>

      {r.missingColumns.length > 0 && (
        <p className="text-[14px] text-[color:hsl(var(--destructive))]">
          The file was rejected: required columns missing —{" "}
          {r.missingColumns.map(label).join(", ")}.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-4 border-t border-[color:hsl(var(--foreground))] pt-3 md:grid-cols-6">
        {[
          ["Rows in file", r.totalRows],
          ["Accepted", r.validRows],
          ["Rejected rows", r.rejectedRows],
          ["Missing values", r.missingCount],
          ["Invalid values", r.invalidCount],
          ["Duplicate keys", r.duplicateCount],
        ].map(([k, v]) => (
          <div key={k as string}>
            <dt className={`text-[12px] tracking-[0.06em] uppercase ${MUTED}`}>
              {k}
            </dt>
            <dd className="text-[22px] tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      {r.unmappedColumns.length > 0 && (
        <p className={`text-[13px] ${MUTED}`}>
          Ignored columns (no declared match): {r.unmappedColumns.join(", ")}.
        </p>
      )}

      {columnRows.length > 0 && (
        <section aria-labelledby="ca-col-issues">
          <h2 id="ca-col-issues" className="text-[17px]">
            Issues by column
          </h2>
          <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
            <thead className="border-b border-[color:hsl(var(--foreground))]">
              <tr>
                <th className={HEADER_CELL}>Column</th>
                <th className={HEADER_CELL}>Missing</th>
                <th className={HEADER_CELL}>Invalid</th>
              </tr>
            </thead>
            <tbody>
              {columnRows.map(([key, v]) => (
                <tr
                  key={key}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={CELL}>{label(key)}</td>
                  <td className={`${CELL} tabular-nums`}>{v.missing}</td>
                  <td className={`${CELL} tabular-nums`}>{v.invalid}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {r.sampleIssues.length > 0 && (
        <section aria-labelledby="ca-sample-issues">
          <h2 id="ca-sample-issues" className="text-[17px]">
            First {r.sampleIssues.length} issues
          </h2>
          <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
            <thead className="border-b border-[color:hsl(var(--foreground))]">
              <tr>
                <th className={HEADER_CELL}>Row</th>
                <th className={HEADER_CELL}>Column</th>
                <th className={HEADER_CELL}>Issue</th>
                <th className={HEADER_CELL}>Value</th>
              </tr>
            </thead>
            <tbody>
              {r.sampleIssues.map((i, idx) => (
                <tr
                  key={`${i.row}-${i.column}-${idx}`}
                  className="border-b border-[color:hsl(var(--border))]"
                >
                  <td className={`${CELL} tabular-nums`}>{i.row}</td>
                  <td className={CELL}>
                    {i.column
                      ? i.column.split("+").map(label).join(" + ")
                      : "—"}
                  </td>
                  <td className={CELL}>{ISSUE_LABEL[i.kind]}</td>
                  <td className={CELL}>{i.value || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
