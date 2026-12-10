import "server-only";
import { prismaSystem } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getFeatureFlags } from "@/lib/feature-flags";
import { loadLicense, type LicenseVerifyResult } from "@/lib/license";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { systemActor } from "@/data-access/audited-mutation";
import { executeCaRuleRun } from "@/data-access/continuous-auditing-runner";

function currentLicense(): LicenseVerifyResult | null {
  if (!process.env.LICENSE_FILE_PATH || !process.env.LICENSE_PUBLIC_KEY) {
    return null;
  }
  const host = process.env.NEXT_PUBLIC_APP_URL
    ? new URL(process.env.NEXT_PUBLIC_APP_URL).hostname
    : "localhost";
  try {
    return loadLicense(host);
  } catch {
    return null;
  }
}

/**
 * Nightly continuous-auditing rule run (SDD M10) for every tenant with the
 * continuous_auditing flag on. Each tenant's run is its own audited
 * transaction under the system actor; one tenant failing does not stop the
 * rest. Re-running over unchanged data creates nothing (fingerprints).
 */
export async function processCaRuleRuns(): Promise<void> {
  const tenants = await prismaSystem.tenant.findMany({
    where: { onboardingCompleted: true },
    select: { id: true, shortName: true, settings: true },
  });
  const license = currentLicense();

  let ran = 0;
  let failed = 0;
  for (const tenant of tenants) {
    if (
      !getFeatureFlags(tenant, license).has(MODULE_FLAGS.continuousAuditing)
    ) {
      continue;
    }
    try {
      const outcome = await executeCaRuleRun(
        systemActor(tenant.id),
        "SCHEDULED",
      );
      ran++;
      logger.info(
        { action: "ca_rule_run_tenant", tenantId: tenant.id, ...outcome },
        "Continuous auditing run completed for tenant",
      );
    } catch (error) {
      failed++;
      logger.error(
        {
          action: "ca_rule_run_tenant_failed",
          tenantId: tenant.id,
          name: tenant.shortName,
          message: error instanceof Error ? error.message : "Unknown error",
        },
        "Continuous auditing run failed for tenant",
      );
    }
  }

  logger.info(
    { action: "ca_rule_run_complete", tenants: tenants.length, ran, failed },
    "Continuous auditing scheduled run completed",
  );
}
