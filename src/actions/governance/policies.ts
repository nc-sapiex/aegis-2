"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { validateFileType } from "@/lib/s3";
import { getObjectStore } from "@/lib/storage/object-store";
import {
  computeNextReviewDue,
  supersededEffectiveTo,
} from "@/lib/governance-calendar-engine";
import { formatDay } from "@/lib/governance-agenda";
import { denied, failure, GovernanceError, invalid, moduleOff } from "./guard";
import {
  CreatePolicySchema,
  parseDay,
  PolicyVersionFieldsSchema,
  RecordPolicyReviewSchema,
  UpdatePolicySchema,
  type ActionResult,
  type CreatePolicyInput,
  type RecordPolicyReviewInput,
  type UpdatePolicyInput,
} from "./schemas";

const MAX_POLICY_BYTES = 4 * 1024 * 1024; // under the 5 MB server-action limit
const LIBRARY_PATH = "/governance/policies";

/** Version label a policy carries before its first approved version. */
const UNVERSIONED = "0.0";

export async function createPolicy(
  input: CreatePolicyInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "policy:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = CreatePolicySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const policy = await withAuditedMutation(
      userActor(session),
      "policy.created",
      async (tx) => {
        if (v.ownerId) {
          const owner = await tx.user.findFirst({
            where: { id: v.ownerId, tenantId },
            select: { id: true },
          });
          if (!owner)
            throw new GovernanceError("Owner not found in this bank.");
        }
        return tx.policyDocument.create({
          data: {
            tenantId,
            name: v.name,
            category: v.category,
            ownerId: v.ownerId,
            reviewFrequencyMonths: v.reviewFrequencyMonths,
            summary: v.summary,
            version: UNVERSIONED,
            status: "DRAFT",
          },
          select: { id: true },
        });
      },
    );
    revalidatePath(LIBRARY_PATH);
    return { success: true, data: policy };
  } catch (error) {
    return failure("createPolicy", error);
  }
}

export async function updatePolicy(
  input: UpdatePolicyInput,
): Promise<ActionResult<null>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "policy:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = UpdatePolicySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "policy.updated",
      async (tx) => {
        const policy = await tx.policyDocument.findFirst({
          where: { id: v.policyId, tenantId },
          select: { id: true },
        });
        if (!policy) throw new GovernanceError("Policy not found.");
        if (v.ownerId) {
          const owner = await tx.user.findFirst({
            where: { id: v.ownerId, tenantId },
            select: { id: true },
          });
          if (!owner)
            throw new GovernanceError("Owner not found in this bank.");
        }
        await tx.policyDocument.update({
          where: { id: policy.id },
          data: {
            ownerId: v.ownerId,
            category: v.category,
            reviewFrequencyMonths: v.reviewFrequencyMonths,
            reviewDueDate: v.reviewDueDate ? parseDay(v.reviewDueDate) : null,
            summary: v.summary,
          },
        });
      },
    );
    revalidatePath(`${LIBRARY_PATH}/${v.policyId}`);
    return { success: true, data: null };
  } catch (error) {
    return failure("updatePolicy", error);
  }
}

/**
 * Upload a new approved version (FormData: policyId, version, approvalDate,
 * effectiveFrom, boardMinutesRef?, changeSummary?, file?). Closes the
 * version it supersedes and recalculates the next review date.
 */
export async function uploadPolicyVersion(
  formData: FormData,
): Promise<ActionResult<{ versionId: string; reviewDueDate: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "policy:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;

  const field = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
  };
  const parsed = PolicyVersionFieldsSchema.safeParse({
    policyId: field("policyId"),
    version: field("version"),
    approvalDate: field("approvalDate"),
    effectiveFrom: field("effectiveFrom"),
    boardMinutesRef: field("boardMinutesRef"),
    changeSummary: field("changeSummary"),
  });
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  const approvalDate = parseDay(v.approvalDate);
  const effectiveFrom = parseDay(v.effectiveFrom);
  if (effectiveFrom < approvalDate) {
    return {
      success: false,
      error: "A version cannot take effect before it is approved.",
    };
  }

  const file = formData.get("file");
  let upload: {
    buffer: Buffer;
    mime: string;
    ext: string;
    name: string;
  } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_POLICY_BYTES) {
      return { success: false, error: "The policy file must be under 4 MB." };
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const type = await validateFileType(
      buffer.subarray(0, 4100).toString("base64"),
    );
    if (!type.valid) return { success: false, error: type.error };
    upload = {
      buffer,
      mime: type.mimeType,
      ext: type.extension,
      name: file.name.slice(0, 200),
    };
  }

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "policy.version_uploaded",
      async (tx) => {
        const policy = await tx.policyDocument.findFirst({
          where: { id: v.policyId, tenantId },
          select: { id: true, reviewFrequencyMonths: true },
        });
        if (!policy) throw new GovernanceError("Policy not found.");
        const latest = await tx.policyVersion.findFirst({
          where: { policyId: policy.id, tenantId },
          orderBy: { effectiveFrom: "desc" },
          select: { id: true, version: true, effectiveFrom: true },
        });
        if (latest && effectiveFrom <= latest.effectiveFrom) {
          throw new GovernanceError(
            `Version ${latest.version} took effect on ${formatDay(latest.effectiveFrom)}; a new version must take effect after it.`,
          );
        }

        let fileRef: string | null = null;
        if (upload) {
          fileRef = `${tenantId}/policies/${policy.id}/${randomUUID()}.${upload.ext}`;
          await getObjectStore().put(fileRef, upload.buffer, upload.mime);
        }

        if (latest) {
          await tx.policyVersion.update({
            where: { id: latest.id },
            data: { effectiveTo: supersededEffectiveTo(effectiveFrom) },
          });
        }
        const created = await tx.policyVersion.create({
          data: {
            tenantId,
            policyId: policy.id,
            version: v.version,
            fileRef,
            fileName: upload?.name ?? null,
            approvalDate,
            effectiveFrom,
            boardMinutesRef: v.boardMinutesRef,
            changeSummary: v.changeSummary,
            uploadedById: session.user.id,
          },
          select: { id: true },
        });
        const reviewDueDate = computeNextReviewDue(
          approvalDate,
          policy.reviewFrequencyMonths,
        );
        await tx.policyDocument.update({
          where: { id: policy.id },
          data: {
            version: v.version,
            approvalDate,
            lastReviewDate: approvalDate,
            reviewDueDate,
            boardMinutesRef: v.boardMinutesRef,
            status: "APPROVED",
            ...(fileRef ? { documentUrl: fileRef } : {}),
          },
        });
        return {
          versionId: created.id,
          reviewDueDate: reviewDueDate.toISOString().slice(0, 10),
        };
      },
    );
    revalidatePath(`${LIBRARY_PATH}/${v.policyId}`);
    revalidatePath(LIBRARY_PATH);
    return { success: true, data: result };
  } catch (error) {
    return failure("uploadPolicyVersion", error);
  }
}

/** Record a review that kept the policy unchanged; rolls the review date on. */
export async function recordPolicyReview(
  input: RecordPolicyReviewInput,
): Promise<ActionResult<{ reviewDueDate: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "policy:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = RecordPolicyReviewSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "policy.reviewed",
      async (tx) => {
        const policy = await tx.policyDocument.findFirst({
          where: { id: v.policyId, tenantId },
          select: { id: true, reviewFrequencyMonths: true },
        });
        if (!policy) throw new GovernanceError("Policy not found.");
        const reviewedOn = parseDay(v.reviewedOn);
        const reviewDueDate = computeNextReviewDue(
          reviewedOn,
          policy.reviewFrequencyMonths,
        );
        await tx.policyDocument.update({
          where: { id: policy.id },
          data: {
            lastReviewDate: reviewedOn,
            reviewDueDate,
            ...(v.boardMinutesRef
              ? { boardMinutesRef: v.boardMinutesRef }
              : {}),
          },
        });
        return { reviewDueDate: reviewDueDate.toISOString().slice(0, 10) };
      },
    );
    revalidatePath(`${LIBRARY_PATH}/${v.policyId}`);
    revalidatePath(LIBRARY_PATH);
    return { success: true, data: result };
  } catch (error) {
    return failure("recordPolicyReview", error);
  }
}
