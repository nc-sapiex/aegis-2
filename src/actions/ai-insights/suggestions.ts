"use server";

import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { getObservationCorpus } from "@/data-access/ai-insights";
import { hasPermission } from "@/lib/permissions";
import { isBranchScopedObservationReader } from "@/lib/access-scope";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { quarterStart } from "@/lib/anomaly-engine";
import {
  buildSmartSuggestions,
  type SmartSuggestions,
} from "@/lib/smart-suggestion-engine";
import { logger } from "@/lib/logger";
import { SmartSuggestionsSchema, type SmartSuggestionsInput } from "./schemas";

type Result =
  { success: true; data: SmartSuggestions } | { success: false; error: string };

/** Below this much text there is nothing to compare. */
const MIN_TEXT = 8;

/**
 * Smart suggestions for the observation entry sidebar (SDD p.48): top 5
 * similar past observations with their severity, RBI circulars and
 * recommended wording, a suggested severity, and emerging themes.
 * Read-only; deterministic TF-IDF over the tenant's own observations.
 */
export async function getSmartSuggestions(
  input: SmartSuggestionsInput,
): Promise<Result> {
  const parsed = SmartSuggestionsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  const roles = session.user.roles;
  if (!tenantId) return { success: false, error: "No tenant context found" };

  // Similar observations are read tenant-wide, so a branch-scoped reader
  // must never reach this even if a future grant gives them the key.
  if (
    !hasPermission(roles, "ai_insights:read") ||
    isBranchScopedObservationReader(roles)
  ) {
    return { success: false, error: "Not authorized." };
  }
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.aiAnalytics))) {
    return { success: false, error: "AI & Advanced Analytics is not enabled." };
  }

  const { title, description, priorSeverity } = parsed.data;
  try {
    const now = new Date();
    const corpus =
      `${title} ${description}`.trim().length < MIN_TEXT
        ? []
        : await getObservationCorpus(tenantId, {
            recentSince: quarterStart(now, 3),
          });
    return {
      success: true,
      data: buildSmartSuggestions({
        title,
        description,
        corpus,
        priorSeverity: priorSeverity ?? null,
      }),
    };
  } catch (error) {
    logger.error(
      { action: "ai_insights.suggestions", tenantId, error },
      "Smart suggestions failed",
    );
    return { success: false, error: "Could not load suggestions." };
  }
}
