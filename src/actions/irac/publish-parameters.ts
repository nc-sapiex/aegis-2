"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { getRequiredSession } from "@/data-access/session";
import { withAuditedMutation, userActor } from "@/data-access/audited-mutation";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  appendIracParameterVersion,
  iracParametersSchema,
} from "@/lib/irac-parameters";
import { logger } from "@/lib/logger";
import {
  PublishIracParametersSchema,
  type PublishIracParametersInput,
} from "./schemas";

/**
 * Publish a new IRAC parameter version (append-only, in tenant settings).
 *
 * Regulatory thresholds change what every later run reports, so this needs
 * both irac:run and admin:manage_settings (the CAE holds both). Earlier
 * versions are kept; runs already completed keep their own snapshot.
 */
export async function publishIracParameters(
  input: PublishIracParametersInput,
): Promise<
  | { success: true; data: { version: number } }
  | { success: false; error: string }
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;

  if (
    !hasPermission(session.user.roles, "irac:run") ||
    !hasPermission(session.user.roles, "admin:manage_settings")
  ) {
    return {
      success: false,
      error: "You do not have permission to change IRAC parameters.",
    };
  }
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.irac))) {
    return { success: false, error: "The IRAC module is not enabled." };
  }

  const parsed = PublishIracParametersSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input.",
    };
  }
  const params = iracParametersSchema.safeParse(parsed.data.parameters);
  if (!params.success) {
    const issue = params.error.issues[0];
    return {
      success: false,
      error: `${issue?.path.join(".") || "parameters"}: ${issue?.message ?? "invalid"}`,
    };
  }

  try {
    const version = await withAuditedMutation(
      userActor(session),
      "irac.parameters_published",
      async (tx) => {
        const tenant = await tx.tenant.findFirst({
          where: { id: tenantId },
          select: { id: true, settings: true },
        });
        if (!tenant || tenant.id !== tenantId) {
          throw new Error("Data isolation violation detected");
        }
        const next = appendIracParameterVersion(tenant.settings, {
          publishedAt: new Date().toISOString(),
          publishedById: session.user.id,
          note: parsed.data.note,
          parameters: params.data,
        });
        await tx.tenant.update({
          where: { id: tenantId },
          data: { settings: next.settings as Prisma.InputJsonValue },
        });
        return next.version;
      },
    );
    revalidatePath("/irac");
    revalidatePath("/irac/parameters");
    return { success: true, data: { version } };
  } catch (error) {
    logger.error(
      { error, action: "irac_publish_parameters", tenantId },
      "IRAC parameter publish failed",
    );
    return { success: false, error: "Failed to publish the parameters." };
  }
}
