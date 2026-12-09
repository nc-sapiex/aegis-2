import { z } from "zod";
import {
  CONTROL_FREQUENCIES,
  CONTROL_TYPES,
  SAMPLE_METHODOLOGIES,
  TEST_TYPES,
  WORK_PROGRAM_CONCLUSIONS,
  WORK_PROGRAM_STATUSES,
} from "@/lib/work-program-engine";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const optionalUuid = z
  .string()
  .uuid()
  .optional()
  .nullable()
  .or(z.literal("").transform(() => null))
  .transform((v) => v ?? null);

export const ControlSchema = z.object({
  controlId: z.string().uuid().optional(),
  controlCode: z
    .string()
    .trim()
    .min(1, "Control code is required")
    .max(20, "Control code must be 20 characters or fewer")
    .regex(/^[A-Za-z0-9-]+$/, "Use letters, digits and hyphens only")
    .transform((v) => v.toUpperCase()),
  processArea: z
    .string()
    .trim()
    .min(1, "Process area is required")
    .max(50)
    .transform((v) => v.toUpperCase().replace(/\s+/g, "_")),
  controlObjective: z
    .string()
    .trim()
    .min(1, "Control objective is required")
    .max(4000),
  description: z
    .string()
    .trim()
    .min(1, "Describe how the control operates")
    .max(4000),
  controlType: z.enum(CONTROL_TYPES),
  frequency: z.enum(CONTROL_FREQUENCIES),
  owner: optionalText(100),
  isKeyControl: z.boolean(),
  riskRegisterId: optionalUuid,
  auditAreaId: optionalUuid,
  branchTypes: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
});
export type ControlInput = z.input<typeof ControlSchema>;

export const SetControlActiveSchema = z.object({
  controlId: z.string().uuid(),
  isActive: z.boolean(),
});

export const TestProcedureSchema = z.object({
  procedureId: z.string().uuid().optional(),
  controlId: z.string().uuid(),
  procedureCode: optionalText(30),
  name: z.string().trim().min(1, "Procedure name is required").max(200),
  testType: z.enum(TEST_TYPES),
  description: z.string().trim().min(1, "List the test steps").max(8000),
  sampleMethodology: z.enum(SAMPLE_METHODOLOGIES).nullable().optional(),
  sampleSize: z.number().int().min(0).max(100000).nullable().optional(),
  sampleGuidance: optionalText(2000),
  expectedEvidence: optionalText(2000),
  passCriteria: optionalText(2000),
});
export type TestProcedureInput = z.input<typeof TestProcedureSchema>;

export const RemoveTestProcedureSchema = z.object({
  procedureId: z.string().uuid(),
});

export const GenerateWorkProgramSchema = z.object({
  engagementId: z.string().uuid(),
  processAreas: z.array(z.string().trim().min(1).max(50)).max(50).default([]),
});
export type GenerateWorkProgramInput = z.input<
  typeof GenerateWorkProgramSchema
>;

export const UpdateWorkProgramItemSchema = z.object({
  itemId: z.string().uuid(),
  assignedToId: optionalUuid,
  status: z.enum(WORK_PROGRAM_STATUSES),
  result: z.enum(WORK_PROGRAM_CONCLUSIONS).nullable(),
  findings: optionalText(8000),
  workpaperRef: optionalText(500),
  actualSampleSize: z.number().int().min(0).max(100000).nullable(),
});
export type UpdateWorkProgramItemInput = z.input<
  typeof UpdateWorkProgramItemSchema
>;

export const RemoveWorkProgramItemSchema = z.object({
  itemId: z.string().uuid(),
});

export const RaiseObservationSchema = z.object({
  itemId: z.string().uuid(),
  moduleId: z.string().uuid("Choose the audit module"),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  pertainsTo: z.enum(["FINANCE", "OPERATIONS", "LEGAL_RECOVERY", "HR", "IT"]),
  title: z.string().trim().min(1, "Title is required").max(200),
  recommendation: z
    .string()
    .trim()
    .min(1, "Recommendation is required")
    .max(4000),
});
export type RaiseObservationInput = z.input<typeof RaiseObservationSchema>;
