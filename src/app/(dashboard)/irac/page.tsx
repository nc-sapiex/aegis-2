import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getBranchNameMap,
  getIracParameterState,
  getIracRun,
  getLatestIracRunId,
  listIracImports,
  listIracRuns,
} from "@/data-access/irac";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { formatIsoDate } from "@/lib/irac-engine";
import { BranchRegister } from "@/components/irac/branch-register";
import { RunFigures } from "@/components/irac/run-figures";
import { DefaultParametersNotice } from "@/components/irac/default-parameters-notice";
import { IracUploadForm } from "@/components/irac/upload-form";
import { IracRunButton } from "@/components/irac/run-button";
import { formatIstTimestamp } from "@/components/irac/format";
import {
  LINK,
  MUTED,
  SECTION_TITLE,
  TABLE,
  TD,
  TD_NUM,
  TH,
  TH_NUM,
} from "@/components/irac/styles";

export default async function IracPage() {
  const session = await requirePermission("irac:read");
  await requireFeature(MODULE_FLAGS.irac);
  const tenantId = session.user.tenantId;
  const canRun = hasPermission(session.user.roles, "irac:run");

  const [params, latestRunId, imports, runs, branches] = await Promise.all([
    getIracParameterState(tenantId),
    getLatestIracRunId(tenantId),
    listIracImports(tenantId),
    listIracRuns(tenantId),
    getBranchNameMap(tenantId),
  ]);
  const latest = latestRunId ? await getIracRun(tenantId, latestRunId) : null;

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[27px]">IRAC &amp; provisioning</h1>
          <p className={`text-[13px] ${MUTED}`}>
            The bank&apos;s NPA classification and provisioning, recomputed
            under RBI IRAC norms from CBS loan data.
          </p>
        </div>
        <Link href="/irac/parameters" className={`text-[13px] ${LINK}`}>
          Parameters (version {params.current.version})
        </Link>
      </div>

      {params.current.isDefault && <DefaultParametersNotice />}

      <section className="space-y-3" aria-labelledby="latest-run">
        <h2 id="latest-run" className={SECTION_TITLE}>
          {latest
            ? `Branch-wise deviations as on ${formatIsoDate(latest.asOnDate)}`
            : "Branch-wise deviations"}
        </h2>
        {latest ? (
          <>
            <p className={`text-[12.5px] ${MUTED}`}>
              Latest run, {latest.fileName}, parameter version{" "}
              {latest.parameterVersion}.{" "}
              <Link href={`/irac/runs/${latest.id}`} className={LINK}>
                Run detail
              </Link>
            </p>
            <RunFigures summary={latest.summary} />
            <BranchRegister
              runId={latest.id}
              rows={latest.summary.byBranch}
              branches={branches}
            />
          </>
        ) : (
          <p className={`text-[13px] ${MUTED}`}>
            No run yet. Import a CBS loan export, then run the recomputation.
          </p>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="imports">
        <h2 id="imports" className={SECTION_TITLE}>
          CBS loan data imports
        </h2>
        {canRun && <IracUploadForm />}
        {imports.length === 0 ? (
          <p className={`text-[13px] ${MUTED}`}>No imports yet.</p>
        ) : (
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH}>As on</th>
                <th className={TH}>File</th>
                <th className={TH_NUM}>Accounts</th>
                <th className={TH_NUM}>Rejected rows</th>
                <th className={TH}>Uploaded by</th>
                <th className={TH_NUM}>Runs</th>
                {canRun && (
                  <th className={TH}>
                    <span className="sr-only">Run</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {imports.map((i) => (
                <tr key={i.id}>
                  <td className={TD}>{formatIsoDate(i.asOnDate)}</td>
                  <td className={TD}>
                    {i.fileName}
                    <div className={`text-[12.5px] ${MUTED}`}>
                      sha256 {i.fileHash.slice(0, 12)}…
                    </div>
                  </td>
                  <td className={TD_NUM}>{i.acceptedRows}</td>
                  <td
                    className={`${TD_NUM} ${i.rejectedRows > 0 ? "text-[color:hsl(var(--warning))]" : ""}`}
                  >
                    {i.rejectedRows}
                  </td>
                  <td className={TD}>{i.uploadedBy}</td>
                  <td className={TD_NUM}>{i.runCount}</td>
                  {canRun && (
                    <td className={TD}>
                      <IracRunButton importId={i.id} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="runs">
        <h2 id="runs" className={SECTION_TITLE}>
          Run log
        </h2>
        {runs.length === 0 ? (
          <p className={`text-[13px] ${MUTED}`}>No runs yet.</p>
        ) : (
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH}>As on</th>
                <th className={TH}>File</th>
                <th className={TH_NUM}>Parameter version</th>
                <th className={TH_NUM}>Accounts</th>
                <th className={TH_NUM}>Exceptions</th>
                <th className={TH}>Run by</th>
                <th className={TH}>Completed</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className={TD}>
                    <Link href={`/irac/runs/${r.id}`} className={LINK}>
                      {formatIsoDate(r.asOnDate)}
                    </Link>
                  </td>
                  <td className={TD}>{r.fileName}</td>
                  <td className={TD_NUM}>{r.parameterVersion}</td>
                  <td className={TD_NUM}>{r.accountCount}</td>
                  <td className={TD_NUM}>{r.exceptionCount}</td>
                  <td className={TD}>{r.runBy}</td>
                  <td className={TD}>{formatIstTimestamp(r.completedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
