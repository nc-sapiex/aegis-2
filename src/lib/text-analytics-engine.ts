/**
 * M11 text analytics (SDD p.48 "NLP clustering", "auto-suggest references").
 * Pure: strings in, vectors and rankings out. No external model, no clock.
 *
 * - tokenize: lower-case words, banking boilerplate and English stop-words
 *   removed, a light suffix stemmer so "loans"/"loan" and "verified"/"verify"
 *   meet.
 * - TF-IDF with smoothed idf, L2-normalised sparse vectors.
 * - cosine similarity and top-k nearest documents.
 * - recurring themes: unigrams and bigrams spread across many documents and
 *   branches, with an "emerging" mark for themes over-represented in the
 *   latest cycle.
 */

// ─── Tokenizer ──────────────────────────────────────────────────────────────

// prettier-ignore
const ENGLISH_STOP_WORDS = [
  "a", "about", "above", "after", "again", "against", "all", "also", "am",
  "an", "and", "any", "are", "as", "at", "be", "because", "been", "before",
  "being", "below", "between", "both", "but", "by", "can", "could", "did",
  "do", "does", "doing", "down", "during", "each", "etc", "few", "for",
  "from", "further", "had", "has", "have", "having", "he", "her", "here",
  "hers", "him", "his", "how", "however", "i", "if", "in", "into", "is",
  "it", "its", "itself", "just", "may", "me", "more", "most", "must", "my",
  "no", "nor", "not", "now", "of", "off", "on", "once", "only", "or",
  "other", "our", "ours", "out", "over", "own", "per", "same", "shall",
  "she", "should", "so", "some", "such", "than", "that", "the", "their",
  "theirs", "them", "then", "there", "these", "they", "this", "those",
  "through", "thus", "to", "too", "under", "until", "up", "upon", "very",
  "via", "was", "we", "were", "what", "when", "where", "whether", "which",
  "while", "who", "whom", "why", "will", "with", "within", "without",
  "would", "yet", "you", "your",
];

/**
 * Words that appear in nearly every audit observation and carry no theme:
 * the bank, the branch, the act of auditing, currency units.
 */
// prettier-ignore
const BANKING_STOP_WORDS = [
  "account", "accounts", "audit", "audited", "auditor", "auditors", "bank",
  "banks", "branch", "branches", "case", "cases", "crore", "crores",
  "date", "dated", "during", "found", "inr", "lakh", "lakhs", "made",
  "manager", "noted", "noticed", "number", "observation", "observations",
  "observed", "period", "reported", "review", "reviewed", "rs", "rupees",
  "sample", "sampled", "seen", "test", "tested", "ucb",
];

export const STOP_WORDS: ReadonlySet<string> = new Set([
  ...ENGLISH_STOP_WORDS,
  ...BANKING_STOP_WORDS,
]);

/** Light, deterministic suffix stripping. Not Porter; enough to merge plurals and tenses. */
export function stem(word: string): string {
  if (word.length <= 4) return word;
  if (word.endsWith("ies") && word.length > 5) return word.slice(0, -3) + "y";
  if (word.endsWith("ing") && word.length > 6) return word.slice(0, -3);
  if (word.endsWith("ied") && word.length > 5) return word.slice(0, -3) + "y";
  if (word.endsWith("ed") && word.length > 5) return word.slice(0, -2);
  if (word.endsWith("es") && /(ss|x|ch|sh)es$/.test(word))
    return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us"))
    return word.slice(0, -1);
  return word;
}

/** Lower-case word tokens, stop-words and pure numbers removed, stemmed. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3) continue;
    if (/^\d+$/.test(raw)) continue;
    if (STOP_WORDS.has(raw)) continue;
    const s = stem(raw);
    if (STOP_WORDS.has(s)) continue;
    out.push(s);
  }
  return out;
}

/** Tokens plus adjacent-pair bigrams ("kyc_update"). */
export function termsWithBigrams(tokens: readonly string[]): string[] {
  const out = [...tokens];
  for (let i = 1; i < tokens.length; i++) {
    out.push(`${tokens[i - 1]}_${tokens[i]}`);
  }
  return out;
}

// ─── TF-IDF ─────────────────────────────────────────────────────────────────

export type SparseVector = ReadonlyMap<string, number>;

export interface TextDocument {
  id: string;
  text: string;
}

export interface TfIdfModel {
  documentCount: number;
  idf: ReadonlyMap<string, number>;
  vectors: ReadonlyMap<string, SparseVector>;
  /** Document order as given, for stable tie-breaking. */
  order: readonly string[];
}

function termCounts(terms: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of terms) counts.set(t, (counts.get(t) ?? 0) + 1);
  return counts;
}

function normalise(weights: Map<string, number>): SparseVector {
  let norm = 0;
  for (const w of weights.values()) norm += w * w;
  norm = Math.sqrt(norm);
  if (norm === 0) return new Map();
  const out = new Map<string, number>();
  for (const [t, w] of weights) out.set(t, w / norm);
  return out;
}

function weigh(
  counts: Map<string, number>,
  idf: ReadonlyMap<string, number>,
): SparseVector {
  const weights = new Map<string, number>();
  for (const [t, c] of counts) {
    const termIdf = idf.get(t);
    if (termIdf === undefined) continue; // unseen term: no evidence
    weights.set(t, (1 + Math.log(c)) * termIdf);
  }
  return normalise(weights);
}

/** idf(t) = ln((1 + N) / (1 + df(t))) + 1; tf = 1 + ln(count). */
export function buildTfIdf(
  docs: readonly TextDocument[],
  options: { bigrams?: boolean } = {},
): TfIdfModel {
  const termsOf = (text: string) =>
    options.bigrams ? termsWithBigrams(tokenize(text)) : tokenize(text);
  const counted = docs.map((d) => ({
    id: d.id,
    counts: termCounts(termsOf(d.text)),
  }));
  const df = new Map<string, number>();
  for (const { counts } of counted) {
    for (const t of counts.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const n = docs.length;
  const idf = new Map<string, number>();
  for (const [t, f] of df) idf.set(t, Math.log((1 + n) / (1 + f)) + 1);
  const vectors = new Map<string, SparseVector>();
  for (const { id, counts } of counted) vectors.set(id, weigh(counts, idf));
  return {
    documentCount: n,
    idf,
    vectors,
    order: docs.map((d) => d.id),
  };
}

/** Vectorise unseen text against an existing model (unknown terms drop out). */
export function vectorize(
  model: TfIdfModel,
  text: string,
  options: { bigrams?: boolean } = {},
): SparseVector {
  const tokens = tokenize(text);
  return weigh(
    termCounts(options.bigrams ? termsWithBigrams(tokens) : tokens),
    model.idf,
  );
}

export function cosineSimilarity(a: SparseVector, b: SparseVector): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of small) {
    const v = large.get(t);
    if (v !== undefined) dot += w * v;
  }
  // Vectors are unit length; clamp float drift.
  return Math.max(0, Math.min(1, dot));
}

export interface SimilarityHit {
  id: string;
  similarity: number;
}

/** Top-k documents by cosine similarity; ties keep corpus order. */
export function findSimilar(
  model: TfIdfModel,
  query: string,
  options: {
    k?: number;
    minSimilarity?: number;
    excludeIds?: readonly string[];
    bigrams?: boolean;
  } = {},
): SimilarityHit[] {
  const k = options.k ?? 5;
  const min = options.minSimilarity ?? 0.1;
  const exclude = new Set(options.excludeIds ?? []);
  const q = vectorize(model, query, { bigrams: options.bigrams });
  if (q.size === 0) return [];
  const hits: (SimilarityHit & { rank: number })[] = [];
  model.order.forEach((id, rank) => {
    if (exclude.has(id)) return;
    const v = model.vectors.get(id);
    if (!v) return;
    const similarity = cosineSimilarity(q, v);
    if (similarity >= min) hits.push({ id, similarity, rank });
  });
  hits.sort((a, b) => b.similarity - a.similarity || a.rank - b.rank);
  return hits.slice(0, k).map(({ id, similarity }) => ({ id, similarity }));
}

// ─── Themes ─────────────────────────────────────────────────────────────────

export interface ThemeDocument extends TextDocument {
  /** Branch (or other group) the document belongs to. */
  group: string;
  /** True when the document belongs to the latest audit cycle. */
  recent?: boolean;
}

export interface Theme {
  /** Display form, underscores turned to spaces. */
  term: string;
  docCount: number;
  groupCount: number;
  /** Sum of the term's TF-IDF weight across documents. */
  weight: number;
  recentCount: number;
  /** Over-represented in the latest cycle relative to earlier cycles. */
  emerging: boolean;
  /** Up to 5 example document ids, corpus order. */
  exampleIds: string[];
}

/**
 * Recurring themes across observations. A term qualifies when it appears in
 * at least `minDocs` documents from at least `minGroups` groups; themes rank
 * by summed TF-IDF weight × group spread. A bigram suppresses its own
 * unigrams when it covers most of their documents, so "cash retention"
 * does not also list "cash" and "retention" separately.
 */
export function topThemes(
  docs: readonly ThemeDocument[],
  options: {
    k?: number;
    minDocs?: number;
    minGroups?: number;
    /** Recent share ÷ earlier share at or above which a theme is emerging. */
    emergingRatio?: number;
  } = {},
): Theme[] {
  const k = options.k ?? 10;
  const minDocs = options.minDocs ?? 3;
  const minGroups = options.minGroups ?? 2;
  const emergingRatio = options.emergingRatio ?? 2;
  if (docs.length === 0) return [];

  const model = buildTfIdf(docs, { bigrams: true });
  const byId = new Map(docs.map((d) => [d.id, d]));
  const stats = new Map<
    string,
    { docs: string[]; groups: Set<string>; weight: number; recent: number }
  >();
  for (const id of model.order) {
    const v = model.vectors.get(id)!;
    const doc = byId.get(id)!;
    for (const [t, w] of v) {
      const s = stats.get(t) ?? {
        docs: [],
        groups: new Set<string>(),
        weight: 0,
        recent: 0,
      };
      s.docs.push(id);
      s.groups.add(doc.group);
      s.weight += w;
      if (doc.recent) s.recent += 1;
      stats.set(t, s);
    }
  }

  const qualified = Array.from(stats.entries()).filter(
    ([, s]) => s.docs.length >= minDocs && s.groups.size >= minGroups,
  );
  const bigramDocs = qualified.filter(([t]) => t.includes("_"));
  const suppressed = new Set<string>();
  for (const [bigram, s] of bigramDocs) {
    for (const part of bigram.split("_")) {
      const uni = stats.get(part);
      if (uni && s.docs.length >= 0.6 * uni.docs.length) suppressed.add(part);
    }
  }

  const recentTotal = docs.filter((d) => d.recent).length;
  const earlierTotal = docs.length - recentTotal;

  return qualified
    .filter(([t]) => !suppressed.has(t))
    .map(([t, s]) => {
      const earlier = s.docs.length - s.recent;
      const recentShare = recentTotal > 0 ? s.recent / recentTotal : 0;
      const earlierShare = earlierTotal > 0 ? earlier / earlierTotal : 0;
      const emerging =
        s.recent >= 2 &&
        recentTotal > 0 &&
        (earlierShare === 0 || recentShare / earlierShare >= emergingRatio);
      return {
        term: t.replace(/_/g, " "),
        docCount: s.docs.length,
        groupCount: s.groups.size,
        weight: s.weight,
        recentCount: s.recent,
        emerging,
        exampleIds: s.docs.slice(0, 5),
        score: s.weight * Math.log(1 + s.groups.size),
      };
    })
    .sort((a, b) => b.score - a.score || (a.term < b.term ? -1 : 1))
    .slice(0, k)
    .map(({ score: _score, ...theme }) => theme);
}
