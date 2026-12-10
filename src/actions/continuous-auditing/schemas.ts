import { z } from "zod";
import { CA_DOMAINS } from "@/lib/ca-data-schemas";
import { CaRuleDefinitionSchema } from "@/lib/ca-rule-engine";
import { DATA_EXCEPTION_STATUSES } from "@/lib/ca-exception-workflow";

export const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export const CA_RULE_CATEGORIES = [
  "CREDIT",
  "CASH",
  "KYC_AML",
  "NPA",
  "OPERATIONAL",
  "STAFF",
] as const;

const ids = z
  .array(z.string().uuid())
  .min(1, "Select at least one exception")
  .max(500);

export const UploadCaDataSchema = z.object({
  domain: z.enum(CA_DOMAINS),
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the data date"),
});

export const InstallRulePackSchema = z.object({
  packCode: z.string().min(1),
});

/** Definition arrives as JSON text from the rule editor. */
const definitionText = z.string().transform((text, ctx) => {
  try {
    const parsed = CaRuleDefinitionSchema.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
    ctx.addIssue({
      code: "custom",
      message: `Rule definition: ${parsed.error.issues[0]?.message ?? "invalid"}`,
    });
  } catch {
    ctx.addIssue({
      code: "custom",
      message: "Rule definition is not valid JSON",
    });
  }
  return z.NEVER;
});

export const SaveCaRuleSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .regex(
      /^[A-Z0-9][A-Z0-9-]{1,19}$/,
      "Code: 2–20 capitals, digits or hyphens",
    ),
  name: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).optional(),
  category: z.enum(CA_RULE_CATEGORIES),
  domain: z.enum(CA_DOMAINS),
  severity: z.enum(SEVERITIES),
  isActive: z.boolean(),
  definition: definitionText,
});
export type SaveCaRuleInput = z.input<typeof SaveCaRuleSchema>;

export const ToggleCaRuleSchema = z.object({
  id: z.string().uuid(),
  isActive: z.boolean(),
});

export const ChangeExceptionStatusSchema = z.object({
  ids,
  to: z.enum(DATA_EXCEPTION_STATUSES),
  note: z.string().trim().max(2000).optional(),
});

export const AssignExceptionsSchema = z.object({
  ids,
  assigneeId: z.string().uuid().nullable(),
});

export const AddExceptionNoteSchema = z.object({
  ids,
  note: z.string().trim().min(1, "Write a note").max(2000),
});

export const EscalateExceptionsSchema = z.object({
  ids,
  moduleId: z.string().uuid("Choose the audit module"),
  engagementId: z.string().uuid().nullable().optional(),
  pertainsTo: z.enum(["FINANCE", "OPERATIONS", "LEGAL_RECOVERY", "HR", "IT"]),
  title: z.string().trim().min(5).max(300),
  recommendation: z.string().trim().min(5).max(5000),
});
