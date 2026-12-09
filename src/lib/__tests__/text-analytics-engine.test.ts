import { describe, expect, it } from "vitest";
import {
  buildTfIdf,
  cosineSimilarity,
  findSimilar,
  stem,
  termsWithBigrams,
  tokenize,
  topThemes,
  vectorize,
  type ThemeDocument,
} from "@/lib/text-analytics-engine";

describe("tokenize", () => {
  it("drops English and banking stop-words, numbers and short tokens", () => {
    expect(
      tokenize("It was observed at the branch that Rs 50,000 cash was kept"),
    ).toEqual(["cash", "kept"]);
  });

  it("stems plurals and tenses so variants meet", () => {
    expect(stem("loans")).toBe("loan");
    expect(stem("verified")).toBe("verify");
    expect(stem("policies")).toBe("policy");
    expect(stem("pending")).toBe("pend");
    expect(stem("process")).toBe("process");
    expect(stem("status")).toBe("status");
    expect(stem("boxes")).toBe("box");
  });

  it("builds adjacent bigrams", () => {
    expect(termsWithBigrams(["kyc", "update", "pend"])).toEqual([
      "kyc",
      "update",
      "pend",
      "kyc_update",
      "update_pend",
    ]);
  });
});

describe("TF-IDF and cosine", () => {
  const docs = [
    { id: "1", text: "KYC documents not updated for high risk customers" },
    { id: "2", text: "Cash retention limit exceeded on several days" },
    { id: "3", text: "KYC periodic update pending for high risk accounts" },
    { id: "4", text: "Locker rent overdue and not recovered" },
  ];
  const model = buildTfIdf(docs);

  it("produces unit-length vectors", () => {
    for (const v of model.vectors.values()) {
      let n = 0;
      for (const w of v.values()) n += w * w;
      expect(n).toBeCloseTo(1, 10);
    }
  });

  it("gives a rarer term a higher idf", () => {
    expect(model.idf.get("kyc")!).toBeLessThan(model.idf.get("locker")!);
  });

  it("cosine of a vector with itself is 1 and with a disjoint one is 0", () => {
    const a = model.vectors.get("1")!;
    expect(cosineSimilarity(a, a)).toBeCloseTo(1, 10);
    expect(cosineSimilarity(a, model.vectors.get("4")!)).toBe(0);
  });

  it("finds the KYC observations for a KYC query, best first", () => {
    const hits = findSimilar(model, "KYC update not done for high risk");
    expect(
      hits
        .map((h) => h.id)
        .slice(0, 2)
        .sort(),
    ).toEqual(["1", "3"]);
    expect(hits[0].similarity).toBeGreaterThanOrEqual(hits[1].similarity);
    expect(hits.find((h) => h.id === "4")).toBeUndefined();
  });

  it("returns nothing for a query of only unknown or stop words", () => {
    expect(findSimilar(model, "the branch was observed")).toEqual([]);
    expect(vectorize(model, "zebra quantum").size).toBe(0);
  });

  it("honours k and excludeIds", () => {
    const hits = findSimilar(model, "KYC high risk", {
      k: 1,
      excludeIds: ["1"],
    });
    expect(hits.map((h) => h.id)).toEqual(["3"]);
  });
});

describe("topThemes", () => {
  const docs: ThemeDocument[] = [
    { id: "a1", group: "A", text: "Cash retention limit exceeded" },
    { id: "b1", group: "B", text: "Cash retention limit breached twice" },
    { id: "c1", group: "C", text: "Cash retention limit not observed" },
    { id: "a2", group: "A", text: "Locker register not maintained" },
    {
      id: "b2",
      group: "B",
      text: "KYC update pending for customers",
      recent: true,
    },
    {
      id: "c2",
      group: "C",
      text: "KYC update pending, re-KYC overdue",
      recent: true,
    },
    {
      id: "d1",
      group: "D",
      text: "KYC update pending for accounts",
      recent: true,
    },
  ];

  it("surfaces themes spread across branches and suppresses covered unigrams", () => {
    const themes = topThemes(docs, { k: 10 });
    const terms = themes.map((t) => t.term);
    expect(terms).toContain("retention limit");
    expect(terms).toContain("kyc update");
    expect(terms).not.toContain("locker"); // one document only
    expect(terms).not.toContain("retention"); // covered by its bigram
  });

  it("marks a theme concentrated in the latest cycle as emerging", () => {
    const themes = topThemes(docs, { k: 20 });
    expect(themes.find((t) => t.term === "kyc update")!.emerging).toBe(true);
    expect(themes.find((t) => t.term === "retention limit")!.emerging).toBe(
      false,
    );
  });

  it("is deterministic and empty for empty input", () => {
    expect(topThemes(docs)).toEqual(topThemes(docs));
    expect(topThemes([])).toEqual([]);
  });
});
