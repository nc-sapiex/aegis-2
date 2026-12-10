import { z } from "zod";

const SEVERITY = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);

/**
 * Draft observation text for the smart-suggestions sidebar (M11). Only the
 * text and an optional rule-derived severity prior; the tenant comes from
 * the session.
 */
export const SmartSuggestionsSchema = z.object({
  title: z.string().max(200).default(""),
  description: z.string().max(10_000).default(""),
  priorSeverity: SEVERITY.nullish(),
});

export type SmartSuggestionsInput = z.input<typeof SmartSuggestionsSchema>;
