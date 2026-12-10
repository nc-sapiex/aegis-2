"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { DEFAULT_BOARD_REVIEW_ITEMS } from "@/lib/governance-calendar-engine";
import { denied, failure, GovernanceError, invalid, moduleOff } from "./guard";
import {
  parseDay,
  RecordReviewCompletionSchema,
  SaveReviewItemSchema,
  type ActionResult,
  type RecordReviewCompletionInput,
  type SaveReviewItemInput,
} from "./schemas";

const CALENDAR_PATH = "/governance/calendar";

/**
 * Add RBI's suggested Board / ACB review list (SDD p67) to the calendar.
 * Items already present (by code) are left untouched. Each is linked to the
 * bank's Board or ACB committee when one is registered.
 */
export async function seedDefaultReviewItems(): Promise<
  ActionResult<{ created: number }>
> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "board:reporting")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;

  try {
    const created = await withAuditedMutation(
      userActor(session),
      "board_review.defaults_added",
      async (tx) => {
        const [existing, committees] = await Promise.all([
          tx.boardReviewItem.findMany({
            where: { tenantId },
            select: { code: true },
          }),
          tx.committee.findMany({
            where: {
              tenantId,
              isActive: true,
              committeeType: { in: ["BOARD", "ACB"] },
            },
            select: { id: true, committeeType: true },
          }),
        ]);
        const have = new Set(existing.map((e) => e.code));
        const committeeFor = (type: string) =>
          committees.find((c) => c.committeeType === type)?.id ?? null;
        const missing = DEFAULT_BOARD_REVIEW_ITEMS.filter(
          (i) => !have.has(i.code),
        );
        if (missing.length === 0) return 0;
        const res = await tx.boardReviewItem.createMany({
          data: missing.map((i) => ({
            tenantId,
            code: i.code,
            title: i.title,
            category: i.category,
            frequency: i.frequency,
            dataSource: i.dataSource,
            committeeId: committeeFor(i.committeeType),
            isMandated: true,
          })),
          skipDuplicates: true,
        });
        return res.count;
      },
    );
    revalidatePath(CALENDAR_PATH);
    return { success: true, data: { created } };
  } catch (error) {
    return failure("seedDefaultReviewItems", error);
  }
}

export async function saveReviewItem(
  input: SaveReviewItemInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "board:reporting")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = SaveReviewItemSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, ...data } = parsed.data;

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      id ? "board_review.item_updated" : "board_review.item_created",
      async (tx) => {
        if (data.committeeId) {
          const committee = await tx.committee.findFirst({
            where: { id: data.committeeId, tenantId },
            select: { id: true },
          });
          if (!committee) throw new GovernanceError("Committee not found.");
        }
        if (id) {
          const existing = await tx.boardReviewItem.findFirst({
            where: { id, tenantId },
            select: { id: true },
          });
          if (!existing) throw new GovernanceError("Review item not found.");
          return tx.boardReviewItem.update({
            where: { id },
            data,
            select: { id: true },
          });
        }
        return tx.boardReviewItem.create({
          data: { ...data, tenantId },
          select: { id: true },
        });
      },
    );
    revalidatePath(CALENDAR_PATH);
    return { success: true, data: saved };
  } catch (error) {
    return failure("saveReviewItem", error);
  }
}

/** Mark one period of a review as placed before the committee. */
export async function recordReviewCompletion(
  input: RecordReviewCompletionInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "board:reporting")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = RecordReviewCompletionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      "board_review.completed",
      async (tx) => {
        const item = await tx.boardReviewItem.findFirst({
          where: { id: v.reviewItemId, tenantId },
          select: { id: true },
        });
        if (!item) throw new GovernanceError("Review item not found.");
        if (v.meetingId) {
          const meeting = await tx.committeeMeeting.findFirst({
            where: { id: v.meetingId, tenantId },
            select: { id: true },
          });
          if (!meeting) throw new GovernanceError("Meeting not found.");
        }
        const data = {
          completedAt: parseDay(v.completedAt),
          completedById: session.user.id,
          meetingId: v.meetingId,
          notes: v.notes,
        };
        return tx.boardReviewCompletion.upsert({
          where: {
            reviewItemId_periodKey: {
              reviewItemId: item.id,
              periodKey: v.periodKey,
            },
          },
          create: {
            tenantId,
            reviewItemId: item.id,
            periodKey: v.periodKey,
            ...data,
          },
          update: data,
          select: { id: true },
        });
      },
    );
    revalidatePath(CALENDAR_PATH);
    return { success: true, data: saved };
  } catch (error) {
    return failure("recordReviewCompletion", error);
  }
}
