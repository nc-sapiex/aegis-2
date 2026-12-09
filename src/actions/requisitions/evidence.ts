"use server";

import { getRequiredSession } from "@/data-access/session";
import { prismaForTenant } from "@/data-access/prisma";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import {
  requireBranchAssignment,
  requireTeamMembership,
} from "@/data-access/access-guards";
import {
  recordUploadIntent,
  consumeUploadIntent,
  UploadIntentError,
} from "@/data-access/upload-intents";
import {
  validateFileType,
  generateRequisitionEvidenceS3Key,
  generateUploadUrl,
  generateDownloadUrl,
  verifyUpload,
} from "@/lib/s3";
import { hasPermission } from "@/lib/permissions";
import {
  canUploadToItem,
  isBranchScopedRequisitionReader,
} from "@/lib/requisition-rules";
import {
  ConfirmEvidenceUploadSchema,
  EvidenceIdSchema,
  MAX_FILES_PER_ITEM,
  RequestEvidenceUploadSchema,
  RequisitionError,
  type ActionResult,
} from "./schemas";
import {
  failure,
  isTenantWideAuditRole,
  loadItemContext,
  revalidateRequisition,
} from "./shared";

/**
 * Evidence for a requisition item, through the server-issued upload intent
 * flow (same properties as observation evidence in actions/auditee.ts):
 *
 * - the server picks the storage key; the client never names one
 * - the intent binds key, tenant, purpose REQUISITION_ITEM, parent item,
 *   content type and maximum size, and is consumed exactly once
 * - type and size recorded on Evidence come from storage (HeadObject), not
 *   from the client
 * - only a Branch Head assigned to the engagement's branch may upload, and
 *   only while the item is Requested or Returned — checked at request and
 *   again at confirm
 */

async function authorizeBranchUpload(
  session: Awaited<ReturnType<typeof getRequiredSession>>,
  itemId: string,
) {
  const context = await loadItemContext(session, itemId);
  if (!context || context.requisition.status === "DRAFT") {
    throw new RequisitionError("Item not found.");
  }
  const branchGuard = await requireBranchAssignment(
    { userId: session.user.id, tenantId: session.user.tenantId },
    context.requisition.engagement.branchId,
  );
  if (!branchGuard.ok) throw new RequisitionError(branchGuard.error);

  const rule = canUploadToItem({
    requisitionStatus: context.requisition.status,
    itemStatus: context.status,
  });
  if (!rule.ok) throw new RequisitionError(rule.error);
  return context;
}

// ─── requestRequisitionEvidenceUpload ──────────────────────────────────────

export async function requestRequisitionEvidenceUpload(input: {
  itemId: string;
  fileHeader: string;
  fileName: string;
  fileSize: number;
}): Promise<
  ActionResult<{ presignedUrl: string; s3Key: string; contentType: string }>
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:respond")) {
    return {
      success: false,
      error: "Only a Branch Head can attach files to a requisition.",
    };
  }

  const parsed = RequestEvidenceUploadSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { itemId, fileHeader, fileSize } = parsed.data;

  try {
    await authorizeBranchUpload(session, itemId);

    const fileType = await validateFileType(fileHeader);
    if (!fileType.valid) return { success: false, error: fileType.error };

    // Pre-check only; the authoritative count runs inside the confirm
    // transaction.
    const db = prismaForTenant(tenantId);
    const existing = await db.evidence.count({
      where: { requisitionItemId: itemId, tenantId, deletedAt: null },
    });
    if (existing >= MAX_FILES_PER_ITEM) {
      return {
        success: false,
        error: `At most ${MAX_FILES_PER_ITEM} files per item.`,
      };
    }

    const s3Key = generateRequisitionEvidenceS3Key(
      tenantId,
      itemId,
      fileType.extension,
    );
    const presignedUrl = await generateUploadUrl(
      s3Key,
      fileType.mimeType,
      fileSize,
    );

    await recordUploadIntent(session, {
      s3Key,
      purpose: "REQUISITION_ITEM",
      parentId: itemId,
      contentType: fileType.mimeType,
      maxFileSize: fileSize,
    });

    return {
      success: true,
      data: { presignedUrl, s3Key, contentType: fileType.mimeType },
    };
  } catch (error) {
    if (error instanceof Error && error.name === "CredentialsProviderError") {
      return {
        success: false,
        error:
          "File upload is not configured. Please contact your administrator.",
      };
    }
    return failure(
      error,
      "request_requisition_evidence_upload",
      { itemId, tenantId },
      "Failed to prepare the upload. Please try again.",
    );
  }
}

// ─── confirmRequisitionEvidenceUpload ──────────────────────────────────────

export async function confirmRequisitionEvidenceUpload(input: {
  itemId: string;
  s3Key: string;
  filename: string;
}): Promise<ActionResult<{ evidenceId: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:respond")) {
    return {
      success: false,
      error: "Only a Branch Head can attach files to a requisition.",
    };
  }

  const parsed = ConfirmEvidenceUploadSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { itemId, s3Key, filename } = parsed.data;

  try {
    const context = await authorizeBranchUpload(session, itemId);

    const stored = await verifyUpload(s3Key);
    if (!stored.exists) {
      return {
        success: false,
        error: "Upload not found in storage. Please try uploading again.",
      };
    }

    const evidence = await withAuditedMutation(
      userActor(session),
      "requisition.evidence_uploaded",
      async (tx) => {
        const intent = await consumeUploadIntent(tx, {
          tenantId,
          s3Key,
          purpose: "REQUISITION_ITEM",
          parentId: itemId,
        });
        if (stored.contentType !== intent.contentType) {
          throw new UploadIntentError(
            "The uploaded file's type does not match the authorised upload.",
          );
        }
        if (
          stored.contentLength <= 0 ||
          stored.contentLength > intent.maxFileSize
        ) {
          throw new UploadIntentError(
            "The uploaded file's size does not match the authorised upload.",
          );
        }

        // Re-check on the transaction: the item may have been answered since.
        const item = await tx.dataRequisitionItem.findFirst({
          where: { id: itemId, tenantId },
          select: { status: true, requisition: { select: { status: true } } },
        });
        if (!item) throw new RequisitionError("Item not found.");
        const rule = canUploadToItem({
          requisitionStatus: item.requisition.status,
          itemStatus: item.status,
        });
        if (!rule.ok) throw new RequisitionError(rule.error);

        const count = await tx.evidence.count({
          where: { requisitionItemId: itemId, tenantId, deletedAt: null },
        });
        if (count >= MAX_FILES_PER_ITEM) {
          throw new RequisitionError(
            `At most ${MAX_FILES_PER_ITEM} files per item.`,
          );
        }

        return tx.evidence.create({
          data: {
            tenantId,
            requisitionItemId: itemId,
            filename,
            s3Key,
            fileSize: stored.contentLength,
            contentType: stored.contentType,
            uploadedById: session.user.id,
          },
          select: { id: true },
        });
      },
    );

    revalidateRequisition(
      context.requisition.engagementId,
      context.requisition.id,
    );
    return { success: true, data: { evidenceId: evidence.id } };
  } catch (error) {
    if (error instanceof UploadIntentError) {
      return { success: false, error: error.message };
    }
    return failure(
      error,
      "confirm_requisition_evidence_upload",
      { itemId, tenantId },
      "Failed to save the file record. Please try again.",
    );
  }
}

// ─── getRequisitionEvidenceDownloadUrl ─────────────────────────────────────

/**
 * Presigned download for a requisition file. Team roles may download any in
 * the tenant; a Branch Head only for their assigned branches.
 */
export async function getRequisitionEvidenceDownloadUrl(input: {
  evidenceId: string;
}): Promise<ActionResult<{ downloadUrl: string }>> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (!hasPermission(session.user.roles, "requisition:read")) {
    return { success: false, error: "Not authorized." };
  }

  const parsed = EvidenceIdSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  try {
    const db = prismaForTenant(tenantId);
    const evidence = await db.evidence.findFirst({
      where: {
        id: parsed.data.evidenceId,
        tenantId,
        deletedAt: null,
        requisitionItemId: { not: null },
      },
      select: {
        s3Key: true,
        requisitionItem: {
          select: {
            requisition: {
              select: {
                status: true,
                engagementId: true,
                engagement: { select: { branchId: true } },
              },
            },
          },
        },
      },
    });
    const requisition = evidence?.requisitionItem?.requisition;
    if (!evidence || !requisition) {
      return { success: false, error: "File not found." };
    }

    // Scope: CAE / Audit Manager tenant-wide; a branch-scoped reader only
    // for an assigned branch's sent requisition; anyone else only as a member
    // of the engagement's audit team (or, holding BRANCH_HEAD too, an
    // assigned branch).
    const actor = { userId: session.user.id, tenantId };
    if (isBranchScopedRequisitionReader(session.user.roles)) {
      if (requisition.status === "DRAFT") {
        return { success: false, error: "File not found." };
      }
      const branchGuard = await requireBranchAssignment(
        actor,
        requisition.engagement.branchId,
      );
      if (!branchGuard.ok) return { success: false, error: "File not found." };
    } else if (!isTenantWideAuditRole(session.user.roles)) {
      const team = await requireTeamMembership(actor, requisition.engagementId);
      const branch =
        !team.ok &&
        session.user.roles.includes("BRANCH_HEAD") &&
        requisition.status !== "DRAFT"
          ? await requireBranchAssignment(
              actor,
              requisition.engagement.branchId,
            )
          : null;
      if (!team.ok && !branch?.ok) {
        return { success: false, error: "File not found." };
      }
    }

    const downloadUrl = await generateDownloadUrl(evidence.s3Key);
    return { success: true, data: { downloadUrl } };
  } catch (error) {
    return failure(
      error,
      "get_requisition_evidence_download_url",
      { evidenceId: parsed.data.evidenceId, tenantId },
      "Failed to prepare the download. Please try again.",
    );
  }
}
