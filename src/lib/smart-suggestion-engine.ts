/**
 * M11 smart suggestions for observation entry (SDD p.48 "Smart Suggestions
 * UI"). Pure: the draft text and a corpus of past observations in, the
 * top similar findings, a suggested severity, RBI circulars and recommended
 * wording out. No Prisma, no clock.
 *
 * Severity combines two sources of evidence:
 * - the rule prior from suggestSeverity() when the finding comes from an
 *   RBIA register row (score label + critical flag); absent on /findings/new.
 * - similarity-weighted votes: each similar past observation votes for its
 *   own severity with weight = cosine similarity.
 * The prior counts as one perfect match. Ties go to the more severe level —
 * an auditor is better served by a prompt to justify downgrading.
 */
import type { ScoreLabel, Severity } from "@/generated/prisma/enums";
import { suggestSeverity } from "./severity-suggestion";
import {
  buildTfIdf,
  findSimilar,
  topThemes,
  type Theme,
} from "./text-analytics-engine";

export const SEVERITY_LADDER: readonly Severity[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
];

export interface PastObservationCircular {
  id: string;
  circularNumber: string;
  title: string;
  url: string | null;
}

export interface PastObservation {
  id: string;
  title: string;
  description: string;
  recommendation: string;
  severity: Severity;
  status: string;
  branchId: string | null;
  branchName: string | null;
  /** ISO date string. */
  createdAt: string;
  circulars: PastObservationCircular[];
  /** True when the observation belongs to the latest audit cycle. */
  recent?: boolean;
}

export interface SimilarObservation extends PastObservation {
  similarity: number;
}

export interface SeveritySuggestion {
  severity: Severity;
  /** Winner's share of the total vote, 0–1. */
  confidence: number;
  votes: Record<Severity, number>;
  reasons: string[];
}

export interface CircularSuggestion extends PastObservationCircular {
  /** Summed similarity of the past observations that cited it. */
  score: number;
  citedBy: number;
}

export interface WordingSuggestion {
  text: string;
  fromObservationId: string;
  similarity: number;
}

export interface SmartSuggestions {
  similar: SimilarObservation[];
  severity: SeveritySuggestion | null;
  circulars: CircularSuggestion[];
  recommendedWording: WordingSuggestion[];
  emergingThemes: Theme[];
}

export function suggestSeverityFromEvidence(
  prior: Severity | null,
  similar: readonly { severity: Severity; similarity: number }[],
  options: { priorWeight?: number } = {},
): SeveritySuggestion | null {
  const priorWeight = options.priorWeight ?? 1;
  const votes: Record<Severity, number> = {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 0,
    CRITICAL: 0,
  };
  const reasons: string[] = [];
  if (prior) {
    votes[prior] += priorWeight;
    reasons.push(`The register tick suggests ${prior.toLowerCase()}.`);
  }
  for (const s of similar) votes[s.severity] += s.similarity;
  const total = SEVERITY_LADDER.reduce((sum, level) => sum + votes[level], 0);
  if (total === 0) return null;

  let winner: Severity = "LOW";
  for (const level of SEVERITY_LADDER) {
    if (votes[level] >= votes[winner]) winner = level; // ties → more severe
  }
  if (similar.length > 0) {
    const agreeing = similar.filter((s) => s.severity === winner).length;
    reasons.push(
      `${agreeing} of ${similar.length} similar past observations were rated ${winner.toLowerCase()}.`,
    );
  }
  return {
    severity: winner,
    confidence: votes[winner] / total,
    votes,
    reasons,
  };
}

function documentText(o: { title: string; description: string }): string {
  // Title twice: it is the auditor's own summary of the finding.
  return `${o.title} ${o.title} ${o.description}`;
}

export function buildSmartSuggestions(input: {
  title: string;
  description: string;
  corpus: readonly PastObservation[];
  tick?: { scoreLabel: ScoreLabel; isCritical: boolean } | null;
  /** A severity already derived from the tick, when the tick itself is not at hand. */
  priorSeverity?: Severity | null;
  k?: number;
  minSimilarity?: number;
}): SmartSuggestions {
  const k = input.k ?? 5;
  const model = buildTfIdf(
    input.corpus.map((o) => ({ id: o.id, text: documentText(o) })),
  );
  const byId = new Map(input.corpus.map((o) => [o.id, o]));
  const hits = findSimilar(
    model,
    documentText({ title: input.title, description: input.description }),
    { k, minSimilarity: input.minSimilarity ?? 0.15 },
  );
  const similar: SimilarObservation[] = hits.map((h) => ({
    ...byId.get(h.id)!,
    similarity: h.similarity,
  }));

  const prior = input.tick
    ? suggestSeverity(input.tick.scoreLabel, input.tick.isCritical)
    : (input.priorSeverity ?? null);
  const severity = suggestSeverityFromEvidence(prior, similar);

  const circularMap = new Map<string, CircularSuggestion>();
  for (const s of similar) {
    for (const c of s.circulars) {
      const prev = circularMap.get(c.id);
      if (prev) {
        prev.score += s.similarity;
        prev.citedBy += 1;
      } else {
        circularMap.set(c.id, { ...c, score: s.similarity, citedBy: 1 });
      }
    }
  }
  const circulars = Array.from(circularMap.values()).sort(
    (a, b) =>
      b.score - a.score || a.circularNumber.localeCompare(b.circularNumber),
  );

  const seen = new Set<string>();
  const recommendedWording: WordingSuggestion[] = [];
  for (const s of similar) {
    const text = s.recommendation.trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    recommendedWording.push({
      text,
      fromObservationId: s.id,
      similarity: s.similarity,
    });
    if (recommendedWording.length === 3) break;
  }

  const emergingThemes = topThemes(
    input.corpus.map((o) => ({
      id: o.id,
      text: documentText(o),
      group: o.branchId ?? "none",
      recent: o.recent,
    })),
    { k: 20 },
  )
    .filter((t) => t.emerging)
    .slice(0, 3);

  return { similar, severity, circulars, recommendedWording, emergingThemes };
}
