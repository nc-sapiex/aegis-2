"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { hasPermission } from "@/lib/permissions";
import { findRulePack } from "@/lib/ca-rule-packs";
import { checkRuleAgainstSchema } from "@/lib/ca-rule-engine";
import { logger } from "@/lib/logger";
import {
  InstallRulePackSchema,
  SaveCaRuleSchema,
  ToggleCaRuleSchema,
  type SaveCaRuleInput,
} from "./schemas";
import { continuousAuditingEnabled, MODULE_OFF_ERROR } from "./guard";

type Result<T> = { success: true; data: T } | { success: false; error: string };

async function guard(): Promise<
  | { ok: true; session: Awaited<ReturnType<typeof getRequiredSession>> }
  | { ok: false; error: string }
> {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "ca:manage")) {
    return { ok: false, error: "You do not have permission to manage rules." };
  }
  if (!(await continuousAuditingEnabled(session.user.tenantId))) {
    return { ok: false, error: MODULE_OFF_ERROR };
  }
  return { ok: true, session };
}

/**
 * Install (or update) a seeded rule pack. Idempotent: a rule already
 * installed keeps the bank's severity, on/off and thresholds unless the pack
 * version is newer, in which case its definition and wording refresh while
 * the bank's on/off and severity stay.
 */
export async function installCaRulePack(
  packCode: string,
): Promise<Result<{ installed: number; updated: number }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const parsed = InstallRulePackSchema.safeParse({ packCode });
  const pack = parsed.success ? findRulePack(parsed.data.packCode) : undefined;
  if (!pack) return { success: false, error: "Unknown rule pack." };
  const tenantId = g.session.user.tenantId;

  try {
    const data = await withAuditedMutation(
      userActor(g.session),
      "ca_rule.pack_installed",
      async (tx) => {
        const existing = await tx.caRule.findMany({
          where: { tenantId, code: { in: pack.rules.map((r) => r.code) } },
          select: { id: true, code: true, packVersion: true, tenantId: true },
        });
        const byCode = new Map(existing.map((r) => [r.code, r]));
        let installed = 0;
        let updated = 0;
        for (const rule of pack.rules) {
          const current = byCode.get(rule.code);
          if (!current) {
            await tx.caRule.create({
              data: {
                tenantId,
                code: rule.code,
                name: rule.name,
                description: rule.description,
                category: pack.category,
                domain: rule.domain,
                severity: rule.severity,
                definition: rule.definition as unknown as Prisma.InputJsonValue,
                packCode: pack.code,
                packVersion: pack.version,
                createdById: g.session.user.id,
              },
            });
            installed++;
          } else if ((current.packVersion ?? 0) < pack.version) {
            await tx.caRule.updateMany({
              where: { id: current.id, tenantId },
              data: {
                name: rule.name,
                description: rule.description,
                definition: rule.definition as unknown as Prisma.InputJsonValue,
                packCode: pack.code,
                packVersion: pack.version,
              },
            });
            updated++;
          }
        }
        return { installed, updated };
      },
    );
    revalidatePath("/continuous-auditing/rules");
    return { success: true, data };
  } catch (error) {
    logger.error(
      { error, action: "ca_install_pack", tenantId },
      "Rule pack install failed",
    );
    return { success: false, error: "Could not install the rule pack." };
  }
}

/** Create a bank rule, or edit any rule (pack rules included). */
export async function saveCaRule(
  input: SaveCaRuleInput,
): Promise<Result<{ id: string }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const parsed = SaveCaRuleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid rule",
    };
  }
  const v = parsed.data;
  const schemaErrors = checkRuleAgainstSchema(v.definition, v.domain);
  if (schemaErrors.length > 0)
    return { success: false, error: schemaErrors[0] };
  const tenantId = g.session.user.tenantId;

  try {
    const data = await withAuditedMutation(
      userActor(g.session),
      v.id ? "ca_rule.updated" : "ca_rule.created",
      async (tx) => {
        const clash = await tx.caRule.findFirst({
          where: {
            tenantId,
            code: v.code,
            ...(v.id ? { NOT: { id: v.id } } : {}),
          },
          select: { id: true },
        });
        if (clash) throw new Error(`Rule code ${v.code} is already in use.`);
        const fields = {
          code: v.code,
          name: v.name,
          description: v.description || null,
          category: v.category,
          domain: v.domain,
          severity: v.severity,
          isActive: v.isActive,
          definition: v.definition as unknown as Prisma.InputJsonValue,
        };
        if (v.id) {
          const res = await tx.caRule.updateMany({
            where: { id: v.id, tenantId },
            data: fields,
          });
          if (res.count === 0) throw new Error("Rule not found.");
          return { id: v.id };
        }
        return tx.caRule.create({
          data: { ...fields, tenantId, createdById: g.session.user.id },
          select: { id: true },
        });
      },
    );
    revalidatePath("/continuous-auditing/rules");
    return { success: true, data };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not save the rule.";
    logger.error({ error, action: "ca_save_rule", tenantId }, message);
    return { success: false, error: message };
  }
}

export async function toggleCaRule(
  id: string,
  isActive: boolean,
): Promise<Result<{ id: string }>> {
  const g = await guard();
  if (!g.ok) return { success: false, error: g.error };
  const parsed = ToggleCaRuleSchema.safeParse({ id, isActive });
  if (!parsed.success) return { success: false, error: "Invalid rule." };
  const tenantId = g.session.user.tenantId;
  try {
    const res = await withAuditedMutation(
      userActor(g.session),
      "ca_rule.toggled",
      (tx) =>
        tx.caRule.updateMany({
          where: { id: parsed.data.id, tenantId },
          data: { isActive: parsed.data.isActive },
        }),
    );
    if (res.count === 0) return { success: false, error: "Rule not found." };
    revalidatePath("/continuous-auditing/rules");
    return { success: true, data: { id } };
  } catch (error) {
    logger.error(
      { error, action: "ca_toggle_rule", tenantId },
      "Rule toggle failed",
    );
    return { success: false, error: "Could not change the rule." };
  }
}
