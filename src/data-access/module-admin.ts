import "server-only";
import { prismaForTenant } from "@/lib/prisma";
import {
  computeModuleShares,
  parseLastModuleScores,
} from "@/lib/module-shares";
import { evaluateApplicability } from "@/lib/module-applicability";
import { CORE_PACK_CODE } from "@/lib/pack/entitlement";
import { replacementsOf, toReplaceable } from "@/lib/module-replacement";

export type ModuleAdminRow = {
  id: string;
  code: string;
  name: string;
  kind: string; // joined "CHECKLIST" | "CHECKLIST, POPULATION_SAMPLE"
  group: "core" | "pack";
  packLabel: string | null; // "Pack · example-forex 1.0.0", or null for core
  isCore: boolean;
  // Codes of installed modules that declare they replace this one (AuditModule.replaces).
  // A core module with any can be switched off once all of them are on.
  replacedBy: string[];
  share: number;
  weight: number;
  isActive: boolean;
  statementCount: number;
  bankStatementCount: number;
  applicabilityText: string; // "All branches" or "<n> of <total> branches" (spec §7.6)
};

export async function getModuleAdminView(
  tenantId: string,
): Promise<ModuleAdminRow[]> {
  const db = prismaForTenant(tenantId);
  const modules = await db.auditModule.findMany({
    where: { tenantId },
    include: {
      packInstall: true,
      nodes: { select: { origin: true } },
      questions: { select: { origin: true } },
    },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });

  const shared = computeModuleShares(
    modules.map((m) => ({
      code: m.code,
      weight: Number(m.weight),
      isActive: m.isActive,
    })),
  );
  const shareByCode = new Map(shared.map((s) => [s.code, s.share]));

  const branches = await db.branch.findMany({
    where: { tenantId },
    select: {
      hasForex: true,
      hasCurrencyChest: true,
      hasGovtBusiness: true,
      hasLockers: true,
      hasAtm: true,
      loanProducts: true,
    },
  });

  function applicabilityText(predicate: unknown): string {
    if (!predicate || Object.keys(predicate as object).length === 0) {
      return "All branches";
    }
    const matching = branches.filter((b) =>
      evaluateApplicability(predicate, b),
    ).length;
    return `${matching} of ${branches.length} branches`;
  }

  // Same rule toggleModule applies: modules of an uninstalled pack are not
  // replacements (src/lib/module-replacement.ts).
  const replaceable = modules.map(toReplaceable);

  return modules.map((m) => {
    const isCore = m.packInstall?.packCode === CORE_PACK_CODE;
    const allContent = [...m.nodes, ...m.questions];
    return {
      id: m.id,
      code: m.code,
      name: m.name,
      kind: m.kinds.join(", "),
      // packId is set for the "core" content pack too (installPack sets it
      // on every module it installs, not just non-core packs), so `group`
      // must key off isCore, not bare packId presence.
      group: isCore || !m.packId ? "core" : "pack",
      packLabel: m.packInstall
        ? `Pack · ${m.packInstall.packCode} ${m.packInstall.version}`
        : null,
      isCore,
      replacedBy: isCore
        ? replacementsOf(m.code, replaceable).map((r) => r.code)
        : [],
      share: shareByCode.get(m.code) ?? 0,
      weight: Number(m.weight),
      isActive: m.isActive,
      statementCount: allContent.length,
      bankStatementCount: allContent.filter((c) => c.origin === "BANK").length,
      applicabilityText: applicabilityText(m.applicability),
    };
  });
}

/**
 * Per-module scores from the tenant's most recently frozen engagement, for
 * the module table's live "would move from X to Y" weight-change preview
 * (spec §7.6). Tenant-wide, not per-branch — a directional preview, not a
 * per-branch recomputation.
 */
export async function getLastFrozenModuleScores(
  tenantId: string,
): Promise<Record<string, number>> {
  const db = prismaForTenant(tenantId);
  const last = await db.branchRbiaScore.findFirst({
    where: { tenantId, frozenAt: { not: null } },
    orderBy: { frozenAt: "desc" },
    select: { moduleScores: true },
  });
  return parseLastModuleScores(last?.moduleScores);
}
