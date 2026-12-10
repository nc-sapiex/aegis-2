/**
 * Seeded IS audit checklists (SDD p.63), shipped as JSON beside this file in
 * `is-audit-checklists/`. Validated once at import; a malformed template
 * fails the unit suite rather than an auditor's page.
 */
import { z } from "zod";
import {
  CHECKLIST_CATEGORIES,
  ITEM_RISK_LEVELS,
  type ChecklistTemplate,
} from "./is-checklist-engine";
import cbs from "./is-audit-checklists/cbs-controls.json";
import channels from "./is-audit-checklists/delivery-channels.json";
import access from "./is-audit-checklists/user-access-management.json";
import bcp from "./is-audit-checklists/bcp-dr.json";
import vendor from "./is-audit-checklists/vendor-outsourcing.json";
import change from "./is-audit-checklists/change-management.json";
import cyber from "./is-audit-checklists/cyber-security.json";

const TemplateSchema = z.object({
  code: z.string().regex(/^IS-[A-Z]+$/),
  version: z.string().min(1),
  category: z.enum(CHECKLIST_CATEGORIES),
  name: z.string().min(1),
  description: z.string().min(1),
  reference: z.string().min(1),
  items: z
    .array(
      z.object({
        code: z.string().regex(/^[A-Z]+-\d{2}$/),
        area: z.string().min(1),
        question: z.string().min(10),
        riskLevel: z.enum(ITEM_RISK_LEVELS),
      }),
    )
    .min(1),
});

export const IS_CHECKLIST_TEMPLATES: readonly ChecklistTemplate[] = [
  cbs,
  channels,
  access,
  bcp,
  vendor,
  change,
  cyber,
].map((t) => TemplateSchema.parse(t));

export function getChecklistTemplate(
  code: string,
): ChecklistTemplate | undefined {
  return IS_CHECKLIST_TEMPLATES.find((t) => t.code === code);
}
