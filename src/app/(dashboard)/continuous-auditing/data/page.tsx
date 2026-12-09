import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listCaUploads } from "@/data-access/continuous-auditing";
import { CA_DOMAINS, CA_DOMAIN_SCHEMAS } from "@/lib/ca-data-schemas";
import { formatDate } from "@/lib/utils";
import { CaSubnav } from "@/components/continuous-auditing/ca-ui";
import {
  CELL,
  HEADER_CELL,
  MUTED,
} from "@/components/continuous-auditing/ca-styles";
import { DataUploadForm } from "@/components/continuous-auditing/data-upload-form";

const TYPE_LABEL: Record<string, string> = {
  string: "Text",
  number: "Amount / number",
  date: "Date",
  time: "Time (HH:MM)",
  boolean: "Yes / No",
  enum: "One of",
};

export default async function ContinuousAuditingDataPage() {
  const session = await requirePermission("ca:read");
  await requireFeature(MODULE_FLAGS.continuousAuditing);
  const uploads = await listCaUploads(session.user.tenantId);
  const canManage = hasPermission(session.user.roles, "ca:manage");
  const domains = CA_DOMAINS.map((d) => ({
    value: d,
    label: CA_DOMAIN_SCHEMAS[d].label,
  }));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[27px]">Continuous auditing</h1>
        <p className={`text-[13px] ${MUTED}`}>
          Datasets uploaded from the bank&apos;s systems, each validated against
          its declared columns. Live connectors to CBS and LOS are not
          configured; data arrives as CSV.
        </p>
      </header>
      <CaSubnav />

      {canManage && (
        <DataUploadForm
          domains={domains}
          defaultDate={new Date().toISOString().slice(0, 10)}
        />
      )}

      <section aria-labelledby="ca-uploads-heading">
        <h2 id="ca-uploads-heading" className="text-[17px]">
          Uploads
        </h2>
        <table className="mt-2 w-full border-t border-[color:hsl(var(--foreground))]">
          <thead className="border-b border-[color:hsl(var(--foreground))]">
            <tr>
              <th className={HEADER_CELL}>Data</th>
              <th className={HEADER_CELL}>File</th>
              <th className={HEADER_CELL}>As of</th>
              <th className={HEADER_CELL}>Accepted</th>
              <th className={HEADER_CELL}>Missing</th>
              <th className={HEADER_CELL}>Invalid</th>
              <th className={HEADER_CELL}>Duplicate</th>
              <th className={HEADER_CELL}>Uploaded</th>
            </tr>
          </thead>
          <tbody>
            {uploads.length === 0 && (
              <tr>
                <td colSpan={8} className={`${CELL} ${MUTED} py-6`}>
                  Nothing uploaded yet.
                </td>
              </tr>
            )}
            {uploads.map((u) => (
              <tr
                key={u.id}
                className="border-b border-[color:hsl(var(--border))]"
              >
                <td className={CELL}>{CA_DOMAIN_SCHEMAS[u.domain].label}</td>
                <td className={CELL}>
                  <Link
                    href={`/continuous-auditing/data/${u.id}`}
                    className="text-[color:hsl(var(--primary))] underline"
                  >
                    {u.fileName}
                  </Link>
                  {u.rejectedFile && (
                    <span className="ml-2 text-[11px] tracking-[0.06em] text-[color:hsl(var(--destructive))] uppercase">
                      Rejected
                    </span>
                  )}
                </td>
                <td className={`${CELL} tabular-nums`}>
                  {formatDate(u.asOfDate)}
                </td>
                <td className={`${CELL} tabular-nums`}>
                  {u.validRows} of {u.totalRows}
                </td>
                <td className={`${CELL} tabular-nums`}>{u.missingCount}</td>
                <td className={`${CELL} tabular-nums`}>{u.invalidCount}</td>
                <td className={`${CELL} tabular-nums`}>{u.duplicateCount}</td>
                <td className={`${CELL} tabular-nums`}>
                  {formatDate(u.createdAt)}
                  {u.uploadedBy ? ` · ${u.uploadedBy}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="ca-schemas-heading" className="space-y-4">
        <h2 id="ca-schemas-heading" className="text-[17px]">
          Declared columns
        </h2>
        <p className={`text-[13px] ${MUTED}`}>
          Header names match the column, its key, or a listed alternative,
          ignoring case and punctuation. Dates may be YYYY-MM-DD, DD/MM/YYYY or
          DD-Mon-YYYY. Rows with a missing required value, an unreadable value,
          or a repeated row key are rejected and counted.
        </p>
        {CA_DOMAINS.map((d) => {
          const schema = CA_DOMAIN_SCHEMAS[d];
          return (
            <details
              key={d}
              className="border-t border-[color:hsl(var(--border))] pt-2"
            >
              <summary className="cursor-pointer text-[14px]">
                {schema.label}{" "}
                <span className={`text-[12.5px] ${MUTED}`}>
                  {schema.description} Row key:{" "}
                  {schema.rowKey
                    .map((k) => schema.columns.find((c) => c.key === k)?.label)
                    .join(" + ")}
                  .
                </span>
              </summary>
              <table className="mt-2 w-full">
                <thead>
                  <tr>
                    <th className={HEADER_CELL}>Column</th>
                    <th className={HEADER_CELL}>Key</th>
                    <th className={HEADER_CELL}>Type</th>
                    <th className={HEADER_CELL}>Required</th>
                  </tr>
                </thead>
                <tbody>
                  {schema.columns.map((c) => (
                    <tr
                      key={c.key}
                      className="border-b border-[color:hsl(var(--border))]"
                    >
                      <td className={CELL}>
                        {c.label}
                        {c.aliases?.length ? (
                          <span className={`text-[12.5px] ${MUTED}`}>
                            {" "}
                            (also {c.aliases.join(", ")})
                          </span>
                        ) : null}
                      </td>
                      <td className={CELL}>{c.key}</td>
                      <td className={CELL}>
                        {TYPE_LABEL[c.type]}
                        {c.values ? ` ${c.values.join(", ")}` : ""}
                      </td>
                      <td className={CELL}>{c.required ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          );
        })}
      </section>
    </div>
  );
}
