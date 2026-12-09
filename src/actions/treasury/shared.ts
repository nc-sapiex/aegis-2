import "server-only";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";

/**
 * Shared helpers for the treasury server actions. Not an action entry point
 * (no "use server"); every action file still calls hasPermission itself.
 */

export type ActionResult<T = null> =
  { success: true; data: T } | { success: false; error: string };

export const NOT_ENABLED = "The treasury module is not enabled for this bank.";

export function treasuryEnabled(tenantId: string): Promise<boolean> {
  return isFeatureEnabled(tenantId, MODULE_FLAGS.treasury);
}

const MAX_CSV_BYTES = 2 * 1024 * 1024;

/** Read an uploaded CSV from a FormData field, or explain why not. */
export async function readCsvUpload(
  formData: FormData,
  field: string,
): Promise<
  { ok: true; name: string; text: string } | { ok: false; error: string }
> {
  const file = formData.get(field);
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Choose a CSV file to upload." };
  }
  if (file.size > MAX_CSV_BYTES) {
    return { ok: false, error: "The file is larger than 2 MB." };
  }
  if (!/\.csv$/i.test(file.name)) {
    return { ok: false, error: "Upload a .csv file." };
  }
  return { ok: true, name: file.name, text: await file.text() };
}

export function formString(formData: FormData, field: string): string {
  const v = formData.get(field);
  return typeof v === "string" ? v.trim() : "";
}

/** yyyy-mm-dd from a date input → UTC midnight, or null. */
export function isoDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value
    ? null
    : d;
}

export function errorMessage(error: unknown): string {
  if ((error as { code?: string })?.code === "P2002") {
    return "A record with the same key already exists.";
  }
  return "The change could not be saved. Try again.";
}
