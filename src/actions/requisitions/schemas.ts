import { z } from "zod";
import {
  ITEM_DESCRIPTION_MAX_LENGTH,
  ITEM_TITLE_MAX_LENGTH,
  REMARK_MAX_LENGTH,
  TEMPLATE_MAX_ITEMS,
} from "@/lib/requisition-rules";

/**
 * Shared Zod schemas and result types for the requisition server actions.
 *
 * No "use server": imported by the actions and by client forms alike.
 */

export type ActionResult<T> =
  { success: true; data: T } | { success: false; error: string };

/** A message safe to show the user, thrown inside a transaction. */
export class RequisitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequisitionError";
  }
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the due date as YYYY-MM-DD.")
  .refine(
    (value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)),
    "Enter a valid due date.",
  );

export const ItemInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Every item needs a title.")
    .max(
      ITEM_TITLE_MAX_LENGTH,
      `Titles are limited to ${ITEM_TITLE_MAX_LENGTH} characters.`,
    ),
  description: z
    .string()
    .trim()
    .max(
      ITEM_DESCRIPTION_MAX_LENGTH,
      `Descriptions are limited to ${ITEM_DESCRIPTION_MAX_LENGTH} characters.`,
    )
    .optional()
    .default(""),
});

export const CreateFromTemplateSchema = z.object({
  engagementId: z.string().uuid("Invalid engagement."),
  dueDate: isoDate,
});

export const UpdateDraftSchema = z.object({
  requisitionId: z.string().uuid("Invalid requisition."),
  dueDate: isoDate,
  items: z
    .array(ItemInputSchema)
    .max(TEMPLATE_MAX_ITEMS, `At most ${TEMPLATE_MAX_ITEMS} items.`),
});

export const AddItemSchema = z.object({
  requisitionId: z.string().uuid("Invalid requisition."),
  item: ItemInputSchema,
});

export const RequisitionIdSchema = z.object({
  requisitionId: z.string().uuid("Invalid requisition."),
});

const remark = z
  .string()
  .max(
    REMARK_MAX_LENGTH,
    `Remarks are limited to ${REMARK_MAX_LENGTH} characters.`,
  )
  .optional()
  .default("");

export const RespondItemSchema = z.object({
  itemId: z.string().uuid("Invalid item."),
  status: z.enum(["SUBMITTED", "NOT_AVAILABLE"]),
  remark,
});

export const ReviewItemSchema = z.object({
  itemId: z.string().uuid("Invalid item."),
  status: z.enum(["ACCEPTED", "RETURNED"]),
  remark,
});

export const TemplateSchema = z.object({
  items: z
    .array(ItemInputSchema)
    .max(TEMPLATE_MAX_ITEMS, `At most ${TEMPLATE_MAX_ITEMS} items.`),
});

export const RequestEvidenceUploadSchema = z.object({
  itemId: z.string().uuid("Invalid item."),
  fileHeader: z.string().min(1, "File header is required."),
  fileName: z.string().min(1, "File name is required."),
  fileSize: z
    .number()
    .int()
    .positive()
    .max(10 * 1024 * 1024, "File must be under 10 MB."),
});

export const ConfirmEvidenceUploadSchema = z.object({
  itemId: z.string().uuid("Invalid item."),
  s3Key: z.string().min(1, "Storage key is required."),
  filename: z.string().trim().min(1, "File name is required.").max(255),
});

export const EvidenceIdSchema = z.object({
  evidenceId: z.string().uuid("Invalid file."),
});

/** `YYYY-MM-DD` → the UTC midnight Prisma stores in a `@db.Date` column. */
export function parseDueDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Due dates are calendar days; one already past is refused. */
export function isPastDueDate(dueDate: Date, now: Date): boolean {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return dueDate.getTime() < today;
}

export const MAX_FILES_PER_ITEM = 10;
