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
 * - switching a module on is always allowed.
 *
 * Content pack library design §3; `AuditModule.replaces`.
 */

export type ReplaceableModule = {
  code: string;
  /** ContentPackInstall.packCode, null for bank-authored modules. */
  packCode: string | null;
  isActive: boolean;
  replaces: string[];
};

export type ToggleVerdict = { ok: true } | { ok: false; error: string };

function list(codes: string[]): string {
  return codes.join(", ");
}

export function checkModuleToggle(
  target: ReplaceableModule,
  nextActive: boolean,
  modules: ReplaceableModule[],
): ToggleVerdict {
  if (nextActive) return { ok: true };

  const others = modules.filter((m) => m.code !== target.code);

  if (target.packCode === CORE_PACK_CODE) {
    const replacements = others.filter((m) => m.replaces.includes(target.code));
    if (replacements.length === 0) {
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
