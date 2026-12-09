import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listCertifications } from "@/data-access/treasury";
import {
  describeRegisterPeriod,
  registerPeriodOf,
} from "@/lib/treasury-engine";
import { checklistProblems } from "@/lib/treasury-certification";
import { OpenCertificationForm } from "@/components/treasury/certification-panels";
import { CertificationState } from "@/components/treasury/certification-state";
import { formatStamp } from "@/components/treasury/format";
import {
  EMPTY,
  LINK,
  PAGE_LEDE,
  PAGE_TITLE,
  SECTION_TITLE,
  TABLE,
  TABLE_HEAD,
  TD,
  TD_NUM,
  TH,
  TH_NUM,
} from "@/components/treasury/styles";

export default async function TreasuryCertificationsPage() {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const canManage = hasPermission(session.user.roles, "treasury:manage");
  const certs = await listCertifications(session.user.tenantId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className={PAGE_TITLE}>Quarterly certification</h1>
        <p className={PAGE_LEDE}>
          The concurrent or internal auditor certifies each quarter that the
          investments reported are actually held; the CAE reviews the
          certificate.
        </p>
      </div>

      {canManage && (
        <section className="space-y-3">
          <h2 className={SECTION_TITLE}>Open a certificate</h2>
          <OpenCertificationForm defaultPeriod={registerPeriodOf(new Date())} />
        </section>
      )}

      <section className="space-y-2">
        <h2 className={SECTION_TITLE}>Certificates</h2>
        {certs.length === 0 ? (
          <p className={EMPTY}>No certificate has been opened yet.</p>
        ) : (
          <table className={TABLE}>
            <thead className={TABLE_HEAD}>
              <tr>
                <th className={TH}>Quarter</th>
                <th className={TH}>State</th>
                <th className={TH_NUM}>Open items</th>
                <th className={TH}>Certified</th>
                <th className={TH}>Reviewed</th>
              </tr>
            </thead>
            <tbody>
              {certs.map((c) => (
                <tr key={c.id}>
                  <td className={TD}>
                    <Link
                      href={`/treasury/certifications/${c.id}`}
                      className={LINK}
                    >
                      {describeRegisterPeriod(c.period)}
                    </Link>
                  </td>
                  <td className={TD}>
                    <CertificationState status={c.status} />
                  </td>
                  <td className={TD_NUM}>
                    {checklistProblems(c.checklist).length}
                  </td>
                  <td className={TD}>{formatStamp(c.certifiedAt)}</td>
                  <td className={TD}>{formatStamp(c.reviewedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
