"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotification } from "@/data-access/in-app-notifications";
import { getEnabledFeatures } from "@/data-access/feature-flags";
import { buildAgendaPack } from "@/data-access/governance-agenda";
import { prismaForTenant } from "@/data-access/prisma";
import { hasPermission } from "@/lib/permissions";
import { validateFileType } from "@/lib/s3";
import { getObjectStore } from "@/lib/storage/object-store";
import { isQuorumMet } from "@/lib/governance-calendar-engine";
import { formatDay } from "@/lib/governance-agenda";
import type { Prisma } from "@/generated/prisma/client";
import { denied, failure, GovernanceError, invalid, moduleOff } from "./guard";
import {
  AddActionItemSchema,
  AddDecisionSchema,
  AttachAgendaPackSchema,
  parseDay,
  RecordMinutesSchema,
  ScheduleMeetingSchema,
  UpdateActionItemSchema,
  type ActionResult,
  type AddActionItemInput,
  type AddDecisionInput,
  type RecordMinutesInput,
  type ScheduleMeetingInput,
  type UpdateActionItemInput,
} from "./schemas";

const MAX_MINUTES_BYTES = 4 * 1024 * 1024; // under the 5 MB server-action limit

async function meetingInTenant(
  tx: Prisma.TransactionClient,
  meetingId: string,
  tenantId: string,
) {
  const meeting = await tx.committeeMeeting.findFirst({
    where: { id: meetingId, tenantId },
    select: {
      id: true,
      committeeId: true,
      meetingDate: true,
      agendaItems: true,
      reportsPresented: true,
      committee: { select: { name: true, quorum: true } },
    },
  });
  if (!meeting) throw new GovernanceError("Meeting not found.");
  return meeting;
}

function meetingPath(meetingId: string) {
  return `/governance/meetings/${meetingId}`;
}

export async function scheduleMeeting(
  input: ScheduleMeetingInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = ScheduleMeetingSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const meeting = await withAuditedMutation(
      userActor(session),
      "committee_meeting.scheduled",
      async (tx) => {
        const committee = await tx.committee.findFirst({
          where: { id: v.committeeId, tenantId },
          select: { id: true },
        });
        if (!committee) throw new GovernanceError("Committee not found.");
        return tx.committeeMeeting.create({
          data: {
            tenantId,
            committeeId: v.committeeId,
            meetingDate: parseDay(v.meetingDate),
            title: v.title,
            agendaItems: v.agendaItems,
            attendees: [],
          },
          select: { id: true },
        });
      },
    );
    revalidatePath(`/governance/committees/${v.committeeId}`);
    return { success: true, data: meeting };
  } catch (error) {
    return failure("scheduleMeeting", error);
  }
}

/** Record attendance, minutes text and outcome; quorum is computed. */
export async function recordMinutes(
  input: RecordMinutesInput,
): Promise<ActionResult<{ quorumMet: boolean | null }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = RecordMinutesSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const result = await withAuditedMutation(
      userActor(session),
      "committee_meeting.minutes_recorded",
      async (tx) => {
        const meeting = await meetingInTenant(tx, v.meetingId, tenantId);
        const attendees = [...new Set(v.attendees)];
        const quorumMet =
          v.status === "COMPLETED"
            ? isQuorumMet(attendees.length, meeting.committee.quorum)
            : null;
        await tx.committeeMeeting.update({
          where: { id: meeting.id },
          data: {
            status: v.status,
            attendees,
            minutesText: v.minutesText,
            quorumMet,
            ...(v.agendaItems ? { agendaItems: v.agendaItems } : {}),
          },
        });
        return { quorumMet };
      },
    );
    revalidatePath(meetingPath(v.meetingId));
    return { success: true, data: result };
  } catch (error) {
    return failure("recordMinutes", error);
  }
}

/** Upload the signed minutes document (FormData: meetingId, file). */
export async function uploadMeetingMinutes(
  formData: FormData,
): Promise<ActionResult<{ minutesRef: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const meetingId = String(formData.get("meetingId") ?? "");
  const file = formData.get("file");
  if (!/^[0-9a-f-]{36}$/i.test(meetingId)) {
    return { success: false, error: "Meeting not found." };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Choose the minutes file." };
  }
  if (file.size > MAX_MINUTES_BYTES) {
    return { success: false, error: "Minutes must be under 4 MB." };
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const type = await validateFileType(
      buffer.subarray(0, 4100).toString("base64"),
    );
    if (!type.valid) return { success: false, error: type.error };
    const key = `${tenantId}/minutes/${meetingId}/${randomUUID()}.${type.extension}`;

    await withAuditedMutation(
      userActor(session),
      "committee_meeting.minutes_uploaded",
      async (tx) => {
        const meeting = await meetingInTenant(tx, meetingId, tenantId);
        // Upload inside the callback so a missing meeting stores nothing; a
        // failed upload rolls the reference back.
        await getObjectStore().put(key, buffer, type.mimeType);
        await tx.committeeMeeting.update({
          where: { id: meeting.id },
          data: { minutesRef: key },
        });
      },
    );
    revalidatePath(meetingPath(meetingId));
    return { success: true, data: { minutesRef: key } };
  } catch (error) {
    return failure("uploadMeetingMinutes", error);
  }
}

export async function addDecision(
  input: AddDecisionInput,
): Promise<ActionResult<{ id: string; sequence: number }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = AddDecisionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const decision = await withAuditedMutation(
      userActor(session),
      "committee_decision.recorded",
      async (tx) => {
        const meeting = await meetingInTenant(tx, v.meetingId, tenantId);
        const last = await tx.committeeDecision.findFirst({
          where: { meetingId: meeting.id, tenantId },
          orderBy: { sequence: "desc" },
          select: { sequence: true },
        });
        return tx.committeeDecision.create({
          data: {
            tenantId,
            meetingId: meeting.id,
            sequence: (last?.sequence ?? 0) + 1,
            agendaRef: v.agendaRef,
            text: v.text,
            createdById: session.user.id,
          },
          select: { id: true, sequence: true },
        });
      },
    );
    revalidatePath(meetingPath(v.meetingId));
    return { success: true, data: decision };
  } catch (error) {
    return failure("addDecision", error);
  }
}

export async function addActionItem(
  input: AddActionItemInput,
): Promise<ActionResult<{ id: string }>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = AddActionItemSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const item = await withAuditedMutation(
      userActor(session),
      "committee_action.created",
      async (tx) => {
        const meeting = await meetingInTenant(tx, v.meetingId, tenantId);
        if (v.decisionId) {
          const decision = await tx.committeeDecision.findFirst({
            where: { id: v.decisionId, meetingId: meeting.id, tenantId },
            select: { id: true },
          });
          if (!decision) throw new GovernanceError("Decision not found.");
        }
        if (v.ownerId) {
          const owner = await tx.user.findFirst({
            where: { id: v.ownerId, tenantId },
            select: { id: true },
          });
          if (!owner)
            throw new GovernanceError("Owner not found in this bank.");
        }
        const created = await tx.committeeActionItem.create({
          data: {
            tenantId,
            meetingId: meeting.id,
            decisionId: v.decisionId ?? null,
            description: v.description,
            ownerId: v.ownerId,
            dueDate: v.dueDate ? parseDay(v.dueDate) : null,
            createdById: session.user.id,
          },
          select: { id: true },
        });
        if (v.ownerId && v.ownerId !== session.user.id) {
          await createInAppNotification(tx, {
            tenantId,
            recipientId: v.ownerId,
            type: "governance.action_assigned",
            title: `${meeting.committee.name}: action assigned to you`,
            body: `${v.description}${v.dueDate ? ` — due ${formatDay(parseDay(v.dueDate))}` : ""}`,
            href: meetingPath(meeting.id),
          });
        }
        return created;
      },
    );
    revalidatePath(meetingPath(v.meetingId));
    return { success: true, data: item };
  } catch (error) {
    return failure("addActionItem", error);
  }
}

export async function updateActionItem(
  input: UpdateActionItemInput,
): Promise<ActionResult<null>> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "committee:manage")) return denied();
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = UpdateActionItemSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;

  try {
    const meetingId = await withAuditedMutation(
      userActor(session),
      "committee_action.updated",
      async (tx) => {
        const item = await tx.committeeActionItem.findFirst({
          where: { id: v.actionItemId, tenantId },
          select: { id: true, meetingId: true },
        });
        if (!item) throw new GovernanceError("Action item not found.");
        await tx.committeeActionItem.update({
          where: { id: item.id },
          data: {
            status: v.status,
            completionNote: v.completionNote,
            completedAt: v.status === "OPEN" ? null : new Date(),
          },
        });
        return item.meetingId;
      },
    );
    revalidatePath(meetingPath(meetingId));
    return { success: true, data: null };
  } catch (error) {
    return failure("updateActionItem", error);
  }
}

/**
 * Build the ACB pack from live data and attach it to the meeting as a
 * snapshot, so the record shows exactly what was placed before the
 * committee. Seeds the agenda from the pack's sections when it is empty.
 */
export async function attachAgendaPack(input: {
  meetingId: string;
}): Promise<ActionResult<{ sections: number }>> {
  const session = await getRequiredSession();
  if (
    !hasPermission(session.user.roles, "committee:manage") ||
    !hasPermission(session.user.roles, "board:agenda")
  ) {
    return denied();
  }
  const tenantId = session.user.tenantId;
  const off = await moduleOff(tenantId);
  if (off) return off;
  const parsed = AttachAgendaPackSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { meetingId } = parsed.data;

  try {
    // Build the pack first, outside the transaction: it is a read-only fan
    // out over prismaForTenant and needs none of the audit context.
    const target = await prismaForTenant(tenantId).committeeMeeting.findFirst({
      where: { id: meetingId, tenantId },
      select: {
        meetingDate: true,
        committee: { select: { name: true } },
      },
    });
    if (!target) return { success: false, error: "Meeting not found." };
    const pack = await buildAgendaPack(session, {
      committeeName: target.committee.name,
      meetingDate: target.meetingDate,
      generatedBy: session.user.name,
      enabledFeatures: await getEnabledFeatures(tenantId),
    });

    const result = await withAuditedMutation(
      userActor(session),
      "committee_meeting.agenda_pack_attached",
      async (tx) => {
        const meeting = await meetingInTenant(tx, meetingId, tenantId);
        const agenda = Array.isArray(meeting.agendaItems)
          ? (meeting.agendaItems as unknown[])
          : [];
        const reports = Array.isArray(meeting.reportsPresented)
          ? (meeting.reportsPresented as Prisma.JsonArray)
          : [];
        await tx.committeeMeeting.update({
          where: { id: meeting.id },
          data: {
            agendaPack: pack as unknown as Prisma.InputJsonValue,
            agendaPackAt: new Date(),
            ...(agenda.length === 0
              ? { agendaItems: pack.sections.map((s) => s.title) }
              : {}),
            reportsPresented: [
              ...reports,
              {
                kind: "ACB_AGENDA_PACK",
                title: pack.title,
                generatedAt: pack.generatedAt,
              },
            ],
          },
        });
        return { sections: pack.sections.length };
      },
    );
    revalidatePath(meetingPath(meetingId));
    return { success: true, data: result };
  } catch (error) {
    return failure("attachAgendaPack", error);
  }
}
