import "server-only";

import type { ModuleFlag } from "@/lib/module-flags";
import type { InspectionComponentId, PackSection } from "@/lib/inspection-pack";

/**
 * Component provider registry for the RBI Inspection Support Pack.
 *
 * A module that owns data for one of the nine SDD p69 components registers
 * a provider here, from a file imported by src/data-access/inspection-pack.ts
 * (add one import line there). Example for the IRAC module:
 *
 *   registerInspectionComponentProvider({
 *     id: "irac.deviations",
 *     componentId: "IRAC_DEVIATIONS",
 *     requiredFlag: MODULE_FLAGS.irac,
 *     priority: 10,
 *     load: (ctx) => loadIracDeviationSections(ctx.tenantId, ctx),
 *   });
 *
 * Rules for a provider:
 * - Read with prismaForTenant(ctx.tenantId) and `where: { tenantId }`, and
 *   assert returned rows' tenantId (DAL step 4).
 * - Return sections only; never write. Use ctx.asOf for ageing, not the clock.
 * - Format amounts with formatAmount and dates as "12 Sep 2026"; the PDF and
 *   XLSX writers print cells as given.
 * - Throwing marks the component "Failed" in the pack; the rest still
 *   generates.
 */

export interface InspectionPackContext {
  tenantId: string;
  /** First calendar year of the fiscal year: 2026 means FY 2026-27. */
  fiscalYear: number;
  fyStart: Date;
  fyEnd: Date;
  /** Position date for ageing and "as of" figures. */
  asOf: Date;
}

export interface InspectionComponentProvider {
  /** Unique, e.g. "core.annual_plan". Re-registering the same id replaces it. */
  id: string;
  componentId: InspectionComponentId;
  /** Module flag that must be on, or null for core data. */
  requiredFlag: ModuleFlag | null;
  /** Higher wins among enabled providers for the same component. */
  priority: number;
  load(ctx: InspectionPackContext): Promise<PackSection[]>;
}

const providers = new Map<string, InspectionComponentProvider>();

export function registerInspectionComponentProvider(
  provider: InspectionComponentProvider,
): void {
  providers.set(provider.id, provider);
}

export function getInspectionComponentProviders(
  componentId: InspectionComponentId,
): InspectionComponentProvider[] {
  return [...providers.values()].filter((p) => p.componentId === componentId);
}
