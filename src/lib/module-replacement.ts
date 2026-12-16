import { CORE_PACK_CODE } from "@/lib/pack/entitlement";

/**
 * Whether a module may be switched on or off, given the tenant's other
 * modules. Pure: takes values, returns a verdict.
 *
 * Invariant: a core module is off only while every installed module that
 * declares it in `replaces` is on. So:
 * - a core module can be switched off once at least one installed module
 *   replaces it and all of those are on;
 * - a module that replaces a core module that is currently off cannot be
 *   switched off until that core module is back on;
 * - switching a module on is allowed, unless its pack is uninstalled.
 *
 * Only an installed module that applies to every branch (applicability {})
 * is a replacement. A module whose pack is uninstalled has its statements
 * deactivated; a module gated on a branch profile field (hasForex,
 * loanProducts, ...) applies only to branches whose profile sets that field,
 * while every core module applies to all branches. Counting either would let
 * a core area drop out of new engagements. The applicability rule stays until
 * core 2.0.0 retires the scraped core areas (library design §3, §9 item 3);
 * setting branch profile fields from a screen does not lift it.
 * The installer restores the invariant after every install and uninstall
 * with `coreModulesToRestore`.
 *
 * Content pack library design §3; `AuditModule.replaces`.
 */

export type ReplaceableModule = {
  code: string;
  /** ContentPackInstall.packCode, null for bank-authored modules. */
  packCode: string | null;
  isActive: boolean;
  replaces: string[];
  /** False when the module's pack is uninstalled; true for bank-authored modules. */
  installed: boolean;
  /** True when the module's applicability is {} (it applies to every branch). */
  appliesToAllBranches: boolean;
};

export type ToggleVerdict = { ok: true } | { ok: false; error: string };

function list(codes: string[]): string {
  return codes.join(", ");
}

/** Modules, other than the core module itself, that declare they replace `coreCode`. */
function declaredReplacementsOf(
  coreCode: string,
  modules: ReplaceableModule[],
): ReplaceableModule[] {
  return modules.filter(
    (m) => m.code !== coreCode && m.replaces.includes(coreCode),
  );
}

/**
 * Modules that count as replacements of `coreCode`: installed, applying to
 * every branch, and declaring it in `replaces`.
 */
export function replacementsOf(
  coreCode: string,
  modules: ReplaceableModule[],
): ReplaceableModule[] {
  return declaredReplacementsOf(coreCode, modules).filter(
    (m) => m.installed && m.appliesToAllBranches,
  );
}

export function checkModuleToggle(
  target: ReplaceableModule,
  nextActive: boolean,
  modules: ReplaceableModule[],
): ToggleVerdict {
  if (nextActive) {
    if (!target.installed) {
      return {
        ok: false,
        error: `${target.code} belongs to an uninstalled pack. Reinstall the pack to switch it on.`,
      };
    }
    return { ok: true };
  }

  const others = modules.filter((m) => m.code !== target.code);

  if (target.packCode === CORE_PACK_CODE) {
    const replacements = replacementsOf(target.code, others);
    if (replacements.length === 0) {
      const gated = declaredReplacementsOf(target.code, others)
        .filter((m) => m.installed && !m.appliesToAllBranches)
        .map((m) => m.code);
      if (gated.length > 0) {
        return {
          ok: false,
          error: `${target.code} cannot be switched off yet: ${list(gated)} ${gated.length === 1 ? "applies" : "apply"} only to branches whose profile sets ${gated.length === 1 ? "it" : "them"} on, and ${target.code} applies to every branch.`,
        };
      }
      return {
        ok: false,
        error: `A core module can be switched off only when an installed module replaces it, and none replaces ${target.code}.`,
      };
    }
    const off = replacements.filter((m) => !m.isActive).map((m) => m.code);
    if (off.length > 0) {
      return {
        ok: false,
        error: `Switch on ${list(off)} first: ${off.length === 1 ? "it replaces" : "they replace"} ${target.code}.`,
      };
    }
    return { ok: true };
  }

  const uncoveredCore = target.replaces.filter((code) =>
    others.some(
      (m) => m.code === code && m.packCode === CORE_PACK_CODE && !m.isActive,
    ),
  );
  if (uncoveredCore.length > 0) {
    return {
      ok: false,
      error: `Switch ${list(uncoveredCore)} back on first: ${target.code} replaces ${uncoveredCore.length === 1 ? "it" : "them"}, and switching it off would leave that ground unaudited.`,
    };
  }
  return { ok: true };
}

/**
 * Codes of core modules that are off although the invariant no longer
 * allows it: nothing installed replaces them any more, or a replacement is
 * off. Run after a pack install, upgrade or uninstall, which can drop a
 * `replaces` entry, add a replacement that starts off, or remove one.
 */
export function coreModulesToRestore(modules: ReplaceableModule[]): string[] {
  return modules
    .filter((m) => m.packCode === CORE_PACK_CODE && !m.isActive)
    .filter((m) => {
      const replacements = replacementsOf(m.code, modules);
      return replacements.length === 0 || replacements.some((r) => !r.isActive);
    })
    .map((m) => m.code);
}

/** The AuditModule fields, with its pack install, that the rules above read. */
export type ModuleRowForReplacement = {
  code: string;
  isActive: boolean;
  replaces: string[];
  applicability: unknown;
  packInstall: { packCode: string; uninstalledAt: Date | null } | null;
};

export function toReplaceable(m: ModuleRowForReplacement): ReplaceableModule {
  return {
    code: m.code,
    packCode: m.packInstall?.packCode ?? null,
    isActive: m.isActive,
    replaces: m.replaces,
    installed: m.packInstall?.uninstalledAt == null,
    appliesToAllBranches:
      m.applicability == null ||
      (typeof m.applicability === "object" &&
        !Array.isArray(m.applicability) &&
        Object.keys(m.applicability).length === 0),
  };
}

/** Prisma `select` for ModuleRowForReplacement. */
export const replacementSelect = {
  id: true,
  code: true,
  isActive: true,
  replaces: true,
  applicability: true,
  packInstall: { select: { packCode: true, uninstalledAt: true } },
} as const;
