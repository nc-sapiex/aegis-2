import { z } from "zod";
import {
  PARA_ACTION_STATUSES,
  REGULATORY_DEPARTMENTS,
  REGULATORY_RISK_CATEGORIES,
  REGULATORY_SEVERITIES,
  REGULATORY_SOURCES,
} from "@/lib/regulatory-hub";
import { ATR_ACTIONS } from "@/lib/atr-state-machine";

/** "YYYY-MM-DD" from a date input, kept as a calendar date (UTC midnight). */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date in YYYY-MM-DD form")
  .transform((v) => new Date(`${v}T00:00:00.000Z`))
  .refine((d) => !isNaN(d.getTime()), "Invalid date");

const optionalIsoDate = z
  .union([z.literal(""), z.null(), isoDate])
  .optional()
  .transform((v) => (v instanceof Date ? v : null));

const optionalUuid = z
  .union([z.literal(""), z.null(), z.string().uuid()])
  .optional()
  .transform((v) => (v ? v : null));

const reportHeader = {
  source: z.enum(REGULATORY_SOURCES, { message: "Choose a source" }),
  referenceNo: z
    .string()
    .trim()
    .min(1, "Reference number is required")
    .max(50, "Reference number must be 50 characters or fewer"),
  dateReceived: isoDate,
  responseDueDate: optionalIsoDate,
};

export const CreateRegulatoryObservationSchema = z
  .object({
    ...reportHeader,
    paraNo: z.string().trim().max(20).optional().default(""),
    description: z
      .string()
      .trim()
      .min(10, "Observation text must be at least 10 characters"),
    severity: z.enum(REGULATORY_SEVERITIES),
    riskCategory: z
      .union([z.literal(""), z.enum(REGULATORY_RISK_CATEGORIES)])
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .refine((v) => !v.responseDueDate || v.responseDueDate >= v.dateReceived, {
    message: "The response due date is before the date received",
    path: ["responseDueDate"],
  });

export type CreateRegulatoryObservationInput = z.input<
  typeof CreateRegulatoryObservationSchema
>;

export const BulkCreateParasSchema = z
  .object({
    ...reportHeader,
    text: z.string().min(1, "Paste at least one para"),
  })
  .refine((v) => !v.responseDueDate || v.responseDueDate >= v.dateReceived, {
    message: "The response due date is before the date received",
    path: ["responseDueDate"],
  });

export type BulkCreateParasInput = z.input<typeof BulkCreateParasSchema>;

export const UpdateParaDetailsSchema = z.object({
  id: z.string().uuid(),
  description: z.string().trim().min(10).optional(),
  severity: z.enum(REGULATORY_SEVERITIES).optional(),
  riskCategory: z
    .union([z.literal(""), z.enum(REGULATORY_RISK_CATEGORIES)])
    .optional(),
  /** Omitted: unchanged. "" or null: cleared. */
  responseDueDate: z
    .union([z.literal(""), z.null(), isoDate])
    .optional()
    .transform((v) =>
      v === undefined ? undefined : v instanceof Date ? v : null,
    ),
});

export type UpdateParaDetailsInput = z.input<typeof UpdateParaDetailsSchema>;

export const SaveAtrDraftSchema = z.object({
  id: z.string().uuid(),
  atrText: z.string().max(20000, "ATR text is too long"),
});

export type SaveAtrDraftInput = z.input<typeof SaveAtrDraftSchema>;

export const TransitionAtrSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(ATR_ACTIONS),
  comment: z.string().trim().max(5000).optional(),
  submissionDate: optionalIsoDate,
  submissionReference: z.string().trim().max(100).optional(),
});

export type TransitionAtrInput = z.input<typeof TransitionAtrSchema>;

const paraActionFields = {
  description: z
    .string()
    .trim()
    .min(5, "Describe the action in at least 5 characters"),
  ownerDepartment: z
    .union([z.literal(""), z.enum(REGULATORY_DEPARTMENTS)])
    .optional()
    .transform((v) => (v ? v : null)),
  ownerBranchId: optionalUuid,
  ownerUserId: optionalUuid,
  targetDate: optionalIsoDate,
  linkedObservationId: optionalUuid,
  linkedComplianceItemId: optionalUuid,
};

export const AddParaActionSchema = z
  .object({ regulatoryObservationId: z.string().uuid(), ...paraActionFields })
  .refine((v) => v.ownerDepartment || v.ownerBranchId, {
    message: "Name an owner department or branch",
    path: ["ownerDepartment"],
  });

export type AddParaActionInput = z.input<typeof AddParaActionSchema>;

export const UpdateParaActionSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(PARA_ACTION_STATUSES),
  completionNote: z.string().trim().max(5000).optional(),
});

export type UpdateParaActionInput = z.input<typeof UpdateParaActionSchema>;
