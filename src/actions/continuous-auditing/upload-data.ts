"use server";

import { revalidatePath } from "next/cache";
import { getRequiredSession } from "@/data-access/session";
import { userActor } from "@/data-access/audited-mutation";
import { ingestCaBatch } from "@/data-access/continuous-auditing-runner";
import { hasPermission } from "@/lib/permissions";
import { csvUploadBatch } from "@/lib/ca-data-source";
import type { DataQualityReport } from "@/lib/ca-data-schemas";
import { logger } from "@/lib/logger";
import { UploadCaDataSchema } from "./schemas";
import { continuousAuditingEnabled, MODULE_OFF_ERROR } from "./guard";

// Below the 5 MB server-action body limit, leaving room for multipart overhead.
const MAX_FILE_BYTES = 4.5 * 1024 * 1024;

/**
 * Upload one domain's CSV extract. Validates it against the domain's column
 * schema, stores the quality report and the valid rows. Running the rules is
 * a separate step (Run rules now, or the nightly schedule).
 */
export async function uploadCaData(
  formData: FormData,
): Promise<
  | { success: true; data: { uploadId: string; report: DataQualityReport } }
  | { success: false; error: string }
> {
  const session = await getRequiredSession();
  const tenantId = session.user.tenantId;
  if (!hasPermission(session.user.roles, "ca:manage")) {
    return {
      success: false,
      error: "You do not have permission to upload data.",
    };
  }
  if (!(await continuousAuditingEnabled(tenantId))) {
    return { success: false, error: MODULE_OFF_ERROR };
  }

  const parsed = UploadCaDataSchema.safeParse({
    domain: formData.get("domain"),
    asOfDate: formData.get("asOfDate"),
  });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Choose a CSV file to upload." };
  }
  if (!/\.csv$/i.test(file.name)) {
    return { success: false, error: "Upload a .csv file." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return {
      success: false,
      error:
        "The file is over 4.5 MB; split it (by branch, say) and upload each part with the same data date.",
    };
  }

  try {
    const batch = csvUploadBatch({
      domain: parsed.data.domain,
      fileName: file.name.slice(0, 200),
      asOfDate: parsed.data.asOfDate,
      text: await file.text(),
    });
    if (batch.headers.length === 0) {
      return { success: false, error: "The file has no header row." };
    }
    const result = await ingestCaBatch(
      userActor(session),
      batch,
      session.user.id,
    );
    revalidatePath("/continuous-auditing");
    revalidatePath("/continuous-auditing/data");
    return { success: true, data: result };
  } catch (error) {
    logger.error(
      { error, action: "ca_upload_data", tenantId },
      "Continuous auditing upload failed",
    );
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Upload failed. Please try again.",
    };
  }
}
