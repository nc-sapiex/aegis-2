"use server";

import { revalidatePath } from "next/cache";
import { prismaForTenant } from "@/data-access/prisma";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { scoreVendor } from "@/lib/is-risk-engine";
import { hasPermission } from "@/lib/permissions";
import { guardIsAudit } from "./guard";
import {
  VendorAssessmentSchema,
  firstIssue,
  type VendorAssessmentInput,
} from "./schemas";

type Result<T> = { success: true; data: T } | { success: false; error: string };

/**
 * Record a vendor / outsourcing risk assessment. The rating is derived from
 * the factors by the risk engine, not typed in.
 */
export async function saveVendorAssessment(
  input: VendorAssessmentInput,
): Promise<Result<{ id: string; riskRating: string; riskScore: number }>> {
  const guard = await guardIsAudit((roles) =>
    hasPermission(roles, "is_audit:manage"),
  );
  if (!guard.ok) return { success: false, error: guard.error };
  const { session } = guard;
  const tenantId = session.user.tenantId;

  const parsed = VendorAssessmentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: firstIssue(parsed.error) };
  }
  const { id, ...fields } = parsed.data;
  const db = prismaForTenant(tenantId);

  let applicationCriticality: string | null = null;
  if (fields.applicationId) {
    const app = await db.applicationInventory.findFirst({
      where: { id: fields.applicationId, tenantId },
      select: { criticality: true },
    });
    if (!app) return { success: false, error: "Application not found." };
    applicationCriticality = app.criticality;
  }
  if (id) {
    const existing = await db.vendorRiskAssessment.findFirst({
      where: { id, tenantId },
      select: { id: true },
    });
    if (!existing) return { success: false, error: "Assessment not found." };
  }

  const now = new Date();
  const risk = scoreVendor({
    applicationCriticality,
    slaCompliance: fields.slaCompliance,
    contractEnd: fields.contractEnd,
    rightToAudit: fields.rightToAudit,
    dataLocalised: fields.dataLocalised,
    exitPlan: fields.exitPlan,
    bcpTested: fields.bcpTested,
    securityCertified: fields.securityCertified,
    subcontracting: fields.subcontracting,
    asOf: now,
  });

  const data = {
    ...fields,
    riskScore: risk.score,
    riskRating: risk.rating,
    lastAssessmentDate: now,
    assessedById: session.user.id,
  };

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      id ? "is_audit.vendor_reassessed" : "is_audit.vendor_assessed",
      async (tx) => {
        if (id) {
          await tx.vendorRiskAssessment.updateMany({
            where: { id, tenantId },
            data,
          });
          return { id };
        }
        return tx.vendorRiskAssessment.create({
          data: { tenantId, ...data },
          select: { id: true },
        });
      },
    );
    revalidatePath("/is-audit/vendors");
    return {
      success: true,
      data: { id: saved.id, riskRating: risk.rating, riskScore: risk.score },
    };
  } catch {
    return { success: false, error: "Could not save the assessment." };
  }
}
