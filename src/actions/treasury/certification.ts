"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import { prismaForTenant } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import {
  describeRegisterPeriod,
  isRegisterPeriod,
} from "@/lib/treasury-engine";
import {
  checkCertificationTransition,
  checklistProblems,
  emptyChecklist,
  nextStatus,
  normaliseChecklist,
  type CertificationStatus,
  type CertificationTransition,
  type ChecklistEntry,
} from "@/lib/treasury-certification";
import {
  NOT_ENABLED,
  errorMessage,
  treasuryEnabled,
  type ActionResult,
} from "./shared";

/** Open the draft certificate for a quarter. One per period. */
export async function createCertification(
  period: string,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:manage")) {
    return { success: false, error: "You cannot open a certificate." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  if (!isRegisterPeriod(period)) {
    return { success: false, error: "Choose a quarter such as 2026-Q3." };
  }
  const existing = await prismaForTenant(
    tenantId,
  ).treasuryCertification.findFirst({
    where: { tenantId, period },
    select: { id: true },
  });
  if (existing) {
    return {
      success: false,
      error: `A certificate for ${describeRegisterPeriod(period)} already exists.`,
    };
  }

  try {
    const id = await withAuditedMutation(
      userActor(session),
      "treasury.certification_opened",
      async (tx) => {
        const row = await tx.treasuryCertification.create({
          data: {
            tenantId,
            period,
            status: "DRAFT",
            checklist: emptyChecklist(),
            createdById: session.user.id,
          },
          select: { id: true },
        });
        return row.id;
      },
    );
    revalidatePath("/treasury/certifications");
    return { success: true, data: { id } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury certificate open failed");
    return { success: false, error: errorMessage(error) };
  }
}

/** Save checklist answers on a draft. */
export async function saveCertificationChecklist(input: {
  id: string;
  checklist: ChecklistEntry[];
  auditorRemark: string;
}): Promise<ActionResult> {
  const session = await getRequiredSession();
  if (
    !hasPermission(session.user.roles, "treasury:manage") &&
    !hasPermission(session.user.roles, "treasury:certify")
  ) {
    return { success: false, error: "You cannot edit this certificate." };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  const cert = await prismaForTenant(tenantId).treasuryCertification.findFirst({
    where: { id: input.id, tenantId },
    select: { id: true, status: true },
  });
  if (!cert) return { success: false, error: "Certificate not found." };
  if (cert.status !== "DRAFT") {
    return { success: false, error: "Only a draft can be edited." };
  }

  const checklist = normaliseChecklist(input.checklist).map((e) => ({
    ...e,
    remark: e.remark.slice(0, 2000),
  }));

  try {
    await withAuditedMutation(
      userActor(session),
      "treasury.certification_checklist_saved",
      async (tx) => {
        await tx.treasuryCertification.updateMany({
          where: { id: input.id, tenantId, status: "DRAFT" },
          data: {
            checklist,
            auditorRemark: input.auditorRemark.trim().slice(0, 4000) || null,
          },
        });
      },
    );
    revalidatePath(`/treasury/certifications/${input.id}`);
    return { success: true, data: null };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury checklist save failed");
    return { success: false, error: errorMessage(error) };
  }
}

const TRANSITION_ACTION = {
  certify: "treasury.certification_certified",
  review: "treasury.certification_reviewed",
  return: "treasury.certification_returned",
} as const;

/**
 * Move a certificate along the workflow: the auditor certifies a complete
 * draft; the CAE reviews it or returns it to draft with a remark.
 */
export async function transitionCertification(input: {
  id: string;
  transition: CertificationTransition;
  remark?: string;
}): Promise<ActionResult<{ status: CertificationStatus }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "treasury:certify")) {
    return {
      success: false,
      error: "You cannot certify treasury investments.",
    };
  }
  const tenantId = session.user.tenantId;
  if (!(await treasuryEnabled(tenantId))) {
    return { success: false, error: NOT_ENABLED };
  }
  if (!(input.transition in TRANSITION_ACTION)) {
    return { success: false, error: "Unknown step." };
  }

  const db = prismaForTenant(tenantId);
  const cert = await db.treasuryCertification.findFirst({
    where: { id: input.id, tenantId },
  });
  if (!cert) return { success: false, error: "Certificate not found." };

  const check = checkCertificationTransition(
    input.transition,
    { userId: session.user.id, roles: session.user.roles },
    {
      status: cert.status as CertificationStatus,
      certifiedById: cert.certifiedById,
    },
  );
  if (!check.ok) return { success: false, error: check.reason };

  const remark = input.remark?.trim() ?? "";
  if (input.transition === "certify") {
    const problems = checklistProblems(normaliseChecklist(cert.checklist));
    if (problems.length > 0) {
      return {
        success: false,
        error: `Complete the checklist first (${problems.length} item(s) open).`,
      };
    }
  }
  if (input.transition === "return" && remark.length < 5) {
    return { success: false, error: "Say why the certificate is returned." };
  }

  const status = nextStatus(input.transition);
  const now = new Date();
  const periodLabel = describeRegisterPeriod(cert.period);
  const href = `/treasury/certifications/${cert.id}`;

  // Who hears about it: the CAE(s) when certified, the certifier otherwise.
  const recipients =
    input.transition === "certify"
      ? (
          await db.user.findMany({
            where: { tenantId, status: "ACTIVE", roles: { has: "CAE" } },
            select: { id: true },
          })
        )
          .map((u) => u.id)
          .filter((id) => id !== session.user.id)
      : cert.certifiedById && cert.certifiedById !== session.user.id
        ? [cert.certifiedById]
        : [];

  try {
    await withAuditedMutation(
      userActor(session),
      TRANSITION_ACTION[input.transition],
      async (tx) => {
        const data =
          input.transition === "certify"
            ? {
                status,
                certifiedById: session.user.id,
                certifiedAt: now,
                reviewRemark: null,
                reviewedById: null,
                reviewedAt: null,
              }
            : input.transition === "review"
              ? {
                  status,
                  reviewedById: session.user.id,
                  reviewedAt: now,
                  reviewRemark: remark || null,
                }
              : {
                  status,
                  reviewRemark: remark,
                  certifiedById: null,
                  certifiedAt: null,
                };
        const updated = await tx.treasuryCertification.updateMany({
          where: { id: cert.id, tenantId, status: cert.status },
          data,
        });
        if (updated.count !== 1) {
          throw new Error("treasury certification changed concurrently");
        }
        await createInAppNotifications(
          tx,
          recipients.map((recipientId) => ({
            tenantId,
            recipientId,
            type: TRANSITION_ACTION[input.transition],
            title:
              input.transition === "certify"
                ? `Treasury certificate for ${periodLabel} is ready for review`
                : input.transition === "review"
                  ? `Treasury certificate for ${periodLabel} was reviewed`
                  : `Treasury certificate for ${periodLabel} was returned`,
            body: remark || null,
            href,
          })),
        );
      },
    );
    revalidatePath("/treasury/certifications");
    revalidatePath(href);
    return { success: true, data: { status } };
  } catch (error) {
    logger.error({ err: error, tenantId }, "treasury certificate step failed");
    return {
      success: false,
      error:
        error instanceof Error && error.message.includes("concurrently")
          ? "Someone else changed this certificate. Reload and try again."
          : errorMessage(error),
    };
  }
}
