/**
 * De-duplication of concurrent audit exceptions against open RBIA
 * observations (SDD M15, p.60).
 *
 * A concurrent auditor often records, month after month, a weakness the
 * RBIA team already holds as an open observation for the same branch. This
 * engine scores each candidate observation on three signals and suggests a
 * link instead of a second finding:
 *
 *   text   normalised token and character-trigram similarity (weight 0.60)
 *   area   the observation's audit area/category belongs to the exception's
 *          concurrent scope area (weight 0.25)
 *   amount the two amounts are close (weight 0.15; when either side has no
 *          amount the signal is dropped and the other weights rescale)
 *
 * The same branch and an open status are hard filters, not signals. Text
 * must clear its own floor so area plus amount alone never suggest a link.
 *
 * Pure: values in, values out. No Prisma, no clock.
 */

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "been",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "its",
  "not",
  "of",
  "on",
  "or",
  "the",
  "to",
  "was",
  "were",
  "with",
  "without",
  "this",
  "that",
  "which",
  "during",
  "observed",
  "noted",
  "found",
  "branch",
  "rs",
  "inr",
]);

/** Very light suffix stripping: enough to meet "reconciliations"/"reconciled". */
function stem(token: string): string {
  for (const suffix of [
    "ations",
    "ation",
    "ings",
    "ing",
    "ies",
    "ed",
    "es",
    "s",
  ]) {
    if (token.length - suffix.length >= 4 && token.endsWith(suffix)) {
      return suffix === "ies"
        ? token.slice(0, -suffix.length) + "y"
        : token.slice(0, -suffix.length);
    }
  }
  return token;
}

/** Lower-case, strip punctuation and stopwords, stem. Numbers are dropped:
 * amounts are compared on their own signal, not as words. */
export function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !/^\d+$/.test(t) && !STOPWORDS.has(t))
    .map(stem);
}

function dice<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  return (2 * shared) / (a.size + b.size);
}

function trigrams(tokens: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of tokens) {
    const padded = ` ${t} `;
    for (let i = 0; i + 3 <= padded.length; i++)
      out.add(padded.slice(i, i + 3));
  }
  return out;
}

/** 0..1. Half token overlap, half trigram overlap (tolerates spelling). */
export function textSimilarity(a: string, b: string): number {
  const ta = normalizeTokens(a);
  const tb = normalizeTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const tokenScore = dice(new Set(ta), new Set(tb));
  const gramScore = dice(trigrams(ta), trigrams(tb));
  return round(0.5 * tokenScore + 0.5 * gramScore);
}

/** Words that place an RBIA audit area or category inside a concurrent scope area. */
export const AREA_KEYWORDS: Record<string, string[]> = {
  CASH: ["cash", "vault", "atm", "currency", "teller", "denomination"],
  INVESTMENTS: [
    "investment",
    "treasury",
    "sgl",
    "csgl",
    "securities",
    "slr",
    "broker",
  ],
  ADVANCES: [
    "advance",
    "loan",
    "credit",
    "sanction",
    "disbursement",
    "npa",
    "irac",
    "drawing power",
  ],
  DEPOSITS: [
    "deposit",
    "kyc",
    "aml",
    "customer",
    "dormant",
    "nomination",
    "tds",
  ],
  OFF_BS: [
    "off-balance",
    "off balance",
    "guarantee",
    "letter of credit",
    "lc",
    "bg",
  ],
  REVENUE_LEAKAGE: [
    "revenue",
    "income",
    "charges",
    "interest",
    "commission",
    "fee",
    "leakage",
  ],
  HOUSEKEEPING: [
    "housekeeping",
    "reconciliation",
    "suspense",
    "sundry",
    "clearing",
    "inter-branch",
  ],
  EDP: ["edp", "it", "cbs", "system", "access", "password"],
};

/** Whether a candidate's area name or category falls inside `scopeArea`. */
export function areaMatches(
  scopeArea: string,
  candidate: { auditAreaName: string | null; riskCategory: string | null },
): boolean {
  const keywords = AREA_KEYWORDS[scopeArea] ?? [];
  const haystack = ` ${[candidate.auditAreaName, candidate.riskCategory]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")} `;
  if (haystack.trim().length === 0) return false;
  return keywords.some((k) =>
    k.length <= 3 ? haystack.includes(` ${k} `) : haystack.includes(k),
  );
}

/** 1 within 5%, 0.5 within 25%, else 0; null when either side has no amount. */
export function amountScore(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null;
  if (a === 0 && b === 0) return 1;
  const gap = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b));
  if (gap <= 0.05) return 1;
  if (gap <= 0.25) return 0.5;
  return 0;
}

export interface DedupException {
  branchId: string | null;
  scopeArea: string;
  /** Checkpoint text plus the auditor's remarks. */
  text: string;
  amount: number | null;
}

export interface DedupCandidate {
  id: string;
  branchId: string | null;
  status: string;
  title: string;
  description: string;
  auditAreaName: string | null;
  riskCategory: string | null;
  amount: number | null;
}

export interface LinkSuggestion {
  observationId: string;
  score: number;
  textScore: number;
  areaMatched: boolean;
  amountScore: number | null;
  reasons: string[];
}

export const DEFAULT_THRESHOLD = 0.45;
export const TEXT_FLOOR = 0.2;

const WEIGHTS = { text: 0.6, area: 0.25, amount: 0.15 };

/**
 * Rank open observations of the same branch that the exception most likely
 * repeats. Returns at most `limit` suggestions scoring at least `threshold`.
 * An exception with no branch (an HO function) matches no observation.
 */
export function suggestLinks(
  exception: DedupException,
  candidates: DedupCandidate[],
  options: { threshold?: number; limit?: number } = {},
): LinkSuggestion[] {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const limit = options.limit ?? 3;
  if (!exception.branchId) return [];

  const out: LinkSuggestion[] = [];
  for (const c of candidates) {
    if (c.branchId !== exception.branchId) continue;
    if (c.status === "CLOSED") continue;

    const textScore = textSimilarity(
      exception.text,
      `${c.title} ${c.description}`,
    );
    if (textScore < TEXT_FLOOR) continue;

    const areaMatched = areaMatches(exception.scopeArea, c);
    const amt = amountScore(exception.amount, c.amount);

    const weightSum =
      WEIGHTS.text + WEIGHTS.area + (amt === null ? 0 : WEIGHTS.amount);
    const raw =
      WEIGHTS.text * textScore +
      WEIGHTS.area * (areaMatched ? 1 : 0) +
      (amt === null ? 0 : WEIGHTS.amount * amt);
    const score = round(raw / weightSum);
    if (score < threshold) continue;

    const reasons = [`Text ${Math.round(textScore * 100)}% similar`];
    if (areaMatched) reasons.push("Same audit area");
    if (amt === 1) reasons.push("Amount within 5%");
    else if (amt === 0.5) reasons.push("Amount within 25%");

    out.push({
      observationId: c.id,
      score,
      textScore,
      areaMatched,
      amountScore: amt,
      reasons,
    });
  }
  return out
    .sort(
      (a, b) =>
        b.score - a.score || a.observationId.localeCompare(b.observationId),
    )
    .slice(0, limit);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
