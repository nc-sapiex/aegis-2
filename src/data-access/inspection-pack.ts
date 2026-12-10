import "server-only";

import { getEnabledFeatures } from "./feature-flags";
import { getRiskMisTenantProfile } from "./risk-mis";
import {
  getInspectionComponentProviders,
  type InspectionPackContext,
} from "./inspection-pack-registry";
import { registerCoreInspectionProviders } from "./inspection-pack-providers";
import { registerSddInspectionProviders } from "./sdd-pack-providers";
import { getFiscalYearDateRange } from "@/lib/fiscal-year";
import { logger } from "@/lib/logger";
import { formatDate } from "@/lib/utils";
import {
  INSPECTION_COMPONENTS,
  errorComponent,
  notEnabledComponent,
  planComponent,
  type InspectionPack,
  type PackComponent,
} from "@/lib/inspection-pack";

// Provider modules register on import. A module that adds a component
// provider adds its import line here, below the core one.
registerCoreInspectionProviders();
registerSddInspectionProviders();

export interface ComponentReadiness {
  order: number;
  title: string;
  dataSource: string;
  content: string;
  moduleName: string;
  ready: boolean;
  reason: string | null;
}

/** Which components will carry data, without loading them (for the pack page). */
export async function getInspectionPackReadiness(
  tenantId: string,
): Promise<ComponentReadiness[]> {
  const flags = await getEnabledFeatures(tenantId);
  return INSPECTION_COMPONENTS.map((def) => {
    const plan = planComponent(
      def,
      getInspectionComponentProviders(def.id),
      flags,
    );
    return {
      order: def.order,
      title: def.title,
      dataSource: def.dataSource,
      content: def.content,
      moduleName: def.moduleName,
      ready: plan.status === "LOAD",
      reason: plan.status === "NOT_ENABLED" ? plan.reason : null,
    };
  });
}

/**
 * Assemble all nine components for one fiscal year. Components load in
 * parallel; one that throws is marked failed and the rest still generate.
 * `asOf` is the position date (the caller passes the request time).
 */
export async function assembleInspectionPack(
  tenantId: string,
  fiscalYear: number,
  asOf: Date,
): Promise<InspectionPack> {
  const [profile, flags] = await Promise.all([
    getRiskMisTenantProfile(tenantId),
    getEnabledFeatures(tenantId),
  ]);
  const { start, end } = getFiscalYearDateRange(fiscalYear);
  const ctx: InspectionPackContext = {
    tenantId,
    fiscalYear,
    fyStart: start,
    fyEnd: end,
    asOf: asOf < end ? asOf : end,
  };

  const components: PackComponent[] = await Promise.all(
    INSPECTION_COMPONENTS.map(async (def) => {
      const providers = getInspectionComponentProviders(def.id);
      const plan = planComponent(def, providers, flags);
      if (plan.status === "NOT_ENABLED") {
        return notEnabledComponent(def, plan.reason);
      }
      const provider = providers[plan.providerIndex];
      try {
        const sections = await provider.load(ctx);
        return { def, status: "READY" as const, sections };
      } catch (error) {
        logger.error(
          { error, tenantId, component: def.id, provider: provider.id },
          "Inspection pack component failed",
        );
        return errorComponent(def);
      }
    }),
  );

  return {
    bankName: profile.name,
    fiscalYearLabel: `${fiscalYear}-${String(fiscalYear + 1).slice(2)}`,
    asOfLabel: formatDate(ctx.asOf),
    generatedAtLabel: asOf.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
    components,
  };
}
