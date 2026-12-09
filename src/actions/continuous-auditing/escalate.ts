"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { createInAppNotifications } from "@/data-access/in-app-notifications";
import { hasPermission } from "@/lib/permissions";
import {
  appendNote,
  canEscalate,
  highestSeverity,
} from "@/lib/ca-exception-workflow";
import { formatDate } from "@/lib/utils";
import { logger } from "@/lib/logger";
import { EscalateExceptionsSchema } from "./schemas";
import { continuousAuditingEnabled, MODULE_OFF_ERROR } from "./guard";

/**
 * Escalate selected data exceptions to one DRAFT observation (SDD M10
 * "exception-to-audit pipeline"). The observation then follows the normal
 * maker-checker lifecycle.
 *
 * Gate: ca:triage AND observation:create. The draft is authored by the
 * escalating user, and only observation authors can submit a draft for
 * review; letting a non-author (CAE, Audit Manager) escalate would strand the
 * draft in DRAFT.
 */
export async function escalateExceptions(input: {
  ids: string[];
  moduleId: string;
  engagementId?: string | null;
  pertainsTo: string;
  title: string;
  recommendation: string;
}): Promise<
  | { success: true; data: { observationId: string; escalated: number } }
  | { success: false; error: string }
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  if (
    !hasPermission(session.user.roles, "ca:triage") ||
    !hasPermission(session.user.roles, "observation:create")
  ) {
    return {
      success: false,
      error:
        "Escalating needs permission to triage exceptions and to create observations.",
    };
  }
  if (!(await continuousAuditingEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }
  const parsed = EscalateExceptionsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }
  const v = parsed.data;

  try {
    const data = await withAuditedMutation(
      userActor(session),
      "data_exception.escalated",
      async (tx) => {
        const rows = await tx.dataException.findMany({
          where: { tenantId, id: { in: v.ids } },
          include: { rule: { select: { code: true, name: true } } },
          orderBy: { detectedAt: "asc" },
        });
        if (rows.length !== v.ids.length)
          throw new Error("Some exceptions were not found.");
        const blocked = rows.filter((r) => !canEscalate(r.status));
        if (blocked.length > 0) {
          throw new Error(
            `${blocked.length} selected exception${blocked.length === 1 ? " is" : "s are"} already escalated or closed.`,
          );
        }

        const auditModule = await tx.auditModule.findFirst({
          where: { id: v.moduleId, tenantId },
          select: { id: true },
        });
        if (!auditModule) throw new Error("Audit module not found.");

        let engagementBranchId: string | null = null;
        if (v.engagementId) {
          const engagement = await tx.auditEngagement.findFirst({
            where: { id: v.engagementId, tenantId },
            select: { id: true, branchId: true },
          });
          if (!engagement) throw new Error("Engagement not found.");
          engagementBranchId = engagement.branchId;
        }

        const branchIds = [...new Set(rows.map((r) => r.branchId))];
        const branchId =
          engagementBranchId ?? (branchIds.length === 1 ? branchIds[0] : null);

        const description = [
          "Raised from continuous-auditing data exceptions:",
          ...rows.map(
            (r) =>
              `- ${r.rule.code} ${r.rule.name} · ${r.rowRef}${r.branchCode ? ` · branch ${r.branchCode}` : ""} · detected ${formatDate(r.detectedAt)}`,
          ),
        ].join("\n");

        const observation = await tx.observation.create({
          data: {
            tenantId,
            title: v.title,
            description,
            recommendation: v.recommendation,
            severity: highestSeverity(rows.map((r) => r.severity)),
            pertainsTo: v.pertainsTo,
            moduleId: auditModule.id,
            status: "DRAFT",
            version: 1,
            branchId,
            engagementId: v.engagementId ?? null,
            riskCategory: "Continuous auditing",
            createdById: session.user.id,
          },
          select: { id: true },
        });

        await tx.observationTimeline.create({
          data: {
            observationId: observation.id,
            tenantId,
            event: "created",
            newValue: "DRAFT",
            comment: `Escalated from ${rows.length} data exception${rows.length === 1 ? "" : "s"}`,
            createdById: session.user.id,
          },
        });

        const now = new Date();
        for (const row of rows) {
          await tx.dataException.updateMany({
            where: { id: row.id, tenantId },
            data: {
              status: "ESCALATED",
              observationId: observation.id,
              engagementId: v.engagementId ?? null,
              statusChangedAt: now,
              statusChangedById: session.user.id,
              notes: appendNote(row.notes, {
                date: formatDate(now),
                author: session.user.name || "User",
                text: `Escalated to observation "${v.title}"`,
              }),
            },
          });
        }

        const assignees = [
          ...new Set(
            rows
              .map((r) => r.assigneeId)
              .filter((id): id is string => !!id && id !== session.user.id),
          ),
        ];
        await createInAppNotifications(
          tx,
          assignees.map((recipientId) => ({
            tenantId,
            recipientId,
            type: "ca.exception_escalated",
            title: "A data exception assigned to you was escalated",
            body: `Draft observation: ${v.title}`,
            href: `/findings/${observation.id}`,
          })),
        );

        return { observationId: observation.id, escalated: rows.length };
      },
    );
    revalidatePath("/continuous-auditing", "layout");
    revalidatePath("/findings");
    return { success: true, data };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not escalate.";
    logger.error({ error, action: "ca_escalate", tenantId }, message);
    return { success: false, error: message };
  }
}
