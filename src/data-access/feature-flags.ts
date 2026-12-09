import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { prismaForTenant } from "./prisma";
import { getRequiredSession } from "./session";
import { getFeatureFlags } from "@/lib/feature-flags";
import { loadLicense, type LicenseVerifyResult } from "@/lib/license";
import type { ModuleFlag } from "@/lib/module-flags";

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

/** Enabled feature keys for a tenant ("core" always included). Cached per request. */
export const getEnabledFeatures = cache(
  async (tenantId: string): Promise<Set<string>> => {
    const tenant = await prismaForTenant(tenantId).tenant.findFirst({
      where: { id: tenantId },
      select: { id: true, settings: true },
    });
    // Step 4: runtime assertion — the row is the session's tenant.
    if (tenant && tenant.id !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
    return getFeatureFlags(tenant ?? { settings: null }, currentLicense());
  },
);

export async function isFeatureEnabled(
  tenantId: string,
  flag: ModuleFlag,
): Promise<boolean> {
  return (await getEnabledFeatures(tenantId)).has(flag);
}

/**
 * Page guard for a non-core module. Redirects to the dashboard when the
 * module is off for the session's tenant. Use after requirePermission().
 */
export async function requireFeature(flag: ModuleFlag) {
  const session = await getRequiredSession();
  if (!(await isFeatureEnabled(session.user.tenantId, flag))) {
    redirect("/dashboard?module_disabled=true");
  }
  return session;
}
