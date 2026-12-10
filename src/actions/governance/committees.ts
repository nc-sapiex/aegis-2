"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { denied, failure, GovernanceError, invalid, moduleOff } from "./guard";
import {
  parseDay,
  RemoveMemberSchema,
  SaveCommitteeSchema,
  SaveMemberSchema,
  type ActionResult,
  type SaveCommitteeInput,
  type SaveMemberInput,
} from "./schemas";

/** Create or update a committee in the registry. */
export async function saveCommittee(
  input: SaveCommitteeInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = SaveCommitteeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { id, ...data } = parsed.data;

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      id ? "committee.updated" : "committee.created",
      async (tx) => {
        if (id) {
          const existing = await tx.committee.findFirst({
            where: { id, tenantId },
            select: { id: true },
          });
          if (!existing) throw new GovernanceError("Committee not found.");
          return tx.committee.update({
            where: { id },
            data,
            select: { id: true },
          });
        }
        return tx.committee.create({
          data: { ...data, tenantId },
          select: { id: true },
        });
      },
    );
    revalidatePath("/governance/committees");
    return { success: true, data: saved };
  } catch (error) {
    return failure("saveCommittee", error);
  }
}

/** Appoint a member, or update an existing member's role and notes. */
export async function saveCommitteeMember(
  input: SaveMemberInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = SaveMemberSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const saved = await withAuditedMutation(
      userActor(session),
      "committee.member_saved",
      async (tx) => {
        const [committee, user] = await Promise.all([
          tx.committee.findFirst({
            where: { id: v.committeeId, tenantId },
            select: { id: true },
          }),
          tx.user.findFirst({
            where: { id: v.userId, tenantId },
            select: { id: true },
          }),
        ]);
        if (!committee) throw new GovernanceError("Committee not found.");
        if (!user) throw new GovernanceError("User not found in this bank.");
        const data = {
          role: v.role,
          appointedDate: v.appointedDate ? parseDay(v.appointedDate) : null,
          qualificationNotes: v.qualificationNotes,
          isFinanceExpert: v.isFinanceExpert,
        };
        return tx.committeeMember.upsert({
          where: {
            committeeId_userId: {
              committeeId: v.committeeId,
              userId: v.userId,
            },
          },
          create: { committeeId: v.committeeId, userId: v.userId, ...data },
          update: data,
          select: { id: true },
        });
      },
    );
    revalidatePath(`/governance/committees/${v.committeeId}`);
    return { success: true, data: saved };
  } catch (error) {
    return failure("saveCommitteeMember", error);
  }
}

export async function removeCommitteeMember(input: {
  committeeId: string;
  userId: string;
}): Promise<ActionResult<null>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = RemoveMemberSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    await withAuditedMutation(
      userActor(session),
      "committee.member_removed",
      async (tx) => {
        const committee = await tx.committee.findFirst({
          where: { id: v.committeeId, tenantId },
          select: { id: true },
        });
        if (!committee) throw new GovernanceError("Committee not found.");
        await tx.committeeMember.deleteMany({
          where: { committeeId: v.committeeId, userId: v.userId },
        });
      },
    );
    revalidatePath(`/governance/committees/${v.committeeId}`);
    return { success: true, data: null };
  } catch (error) {
    return failure("removeCommitteeMember", error);
  }
}
