import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getCertification } from "@/data-access/treasury";
import { describeRegisterPeriod } from "@/lib/treasury-engine";
import { checkCertificationTransition } from "@/lib/treasury-certification";
import { CertificationEditor } from "@/components/treasury/certification-panels";
import { CertificationState } from "@/components/treasury/certification-state";
import { formatStamp } from "@/components/treasury/format";
import { LINK, PAGE_LEDE, PAGE_TITLE } from "@/components/treasury/styles";

export default async function TreasuryCertificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePermission("treasury:read");
  await requireFeature(MODULE_FLAGS.treasury);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const cert = await getCertification(session.user.tenantId, id);
  if (!cert) notFound();

  const roles = session.user.roles;
  const actor = { userId: session.user.id, roles };
  const subject = { status: cert.status, certifiedById: cert.certifiedById };
  const name = (userId: string | null) =>
    userId ? (cert.people[userId] ?? "a former user") : "—";

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className={PAGE_TITLE}>
          Treasury certificate, {describeRegisterPeriod(cert.period)}
        </h1>
        <p className={PAGE_LEDE}>
          <CertificationState status={cert.status} />
          {cert.certifiedAt &&
            ` · certified by ${name(cert.certifiedById)} on ${formatStamp(cert.certifiedAt)}`}
          {cert.reviewedAt &&
            ` · reviewed by ${name(cert.reviewedById)} on ${formatStamp(cert.reviewedAt)}`}{" "}
          ·{" "}
          <Link href="/treasury/certifications" className={LINK}>
            All certificates
          </Link>
        </p>
        {cert.reviewRemark && (
          <p className="text-[13px]">
            <span className="text-[color:hsl(var(--muted-foreground))]">
              CAE remark:
            </span>{" "}
            {cert.reviewRemark}
          </p>
        )}
      </div>

      <CertificationEditor
        id={cert.id}
        status={cert.status}
        checklist={cert.checklist}
        auditorRemark={cert.auditorRemark ?? ""}
        canEdit={
          hasPermission(roles, "treasury:manage") ||
          hasPermission(roles, "treasury:certify")
        }
        canCertify={checkCertificationTransition("certify", actor, subject).ok}
        canReview={checkCertificationTransition("review", actor, subject).ok}
      />
    </div>
  );
}
