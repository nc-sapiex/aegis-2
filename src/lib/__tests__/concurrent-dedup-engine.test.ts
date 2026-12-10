import { describe, it, expect } from "vitest";
import {
  normalizeTokens,
  textSimilarity,
  areaMatches,
  amountScore,
  suggestLinks,
  type DedupCandidate,
  type DedupException,
} from "@/lib/concurrent-dedup-engine";

const BRANCH = "b-1";

function candidate(over: Partial<DedupCandidate> = {}): DedupCandidate {
  return {
    id: "obs-1",
    branchId: BRANCH,
    status: "ISSUED",
    title: "Cash retention limit exceeded",
    description:
      "Cash balance at the vault exceeded the approved retention limit on several days without HO approval.",
    auditAreaName: "Cash Management",
    riskCategory: null,
    amount: 250000,
    ...over,
  };
}

const exception: DedupException = {
  branchId: BRANCH,
  scopeArea: "CASH",
  text: "Retention limit compliance. Vault cash exceeded the retention limit on 4 days, no HO approval on record.",
  amount: 260000,
};

describe("normalizeTokens", () => {
  it("lower-cases, drops punctuation, numbers and stopwords, and stems", () => {
    expect(
      normalizeTokens("The Reconciliations were NOT done, Rs 5,000!"),
    ).toEqual(["reconcili", "done"]);
  });

  it("meets inflected forms of the same word", () => {
    expect(normalizeTokens("exceeded")).toEqual(normalizeTokens("exceeds"));
  });
});

describe("textSimilarity", () => {
  it("is 1 for the same text and 0 for nothing in common", () => {
    expect(textSimilarity("vault cash excess", "vault cash excess")).toBe(1);
    expect(textSimilarity("vault cash excess", "nomination missing")).toBe(0);
  });

  it("scores paraphrases well above unrelated text", () => {
    const close = textSimilarity(
      "Cash retention limit exceeded at vault",
      "Vault cash exceeded the retention limit",
    );
    const far = textSimilarity(
      "Cash retention limit exceeded at vault",
      "KYC documents not updated for high-risk customers",
    );
    expect(close).toBeGreaterThan(0.6);
    expect(far).toBeLessThan(0.2);
  });

  it("tolerates a spelling slip through trigrams", () => {
    expect(
      textSimilarity(
        "drawing power not calculated",
        "drawing powr not calculatd",
      ),
    ).toBeGreaterThan(0.5);
  });

  it("returns 0 when either side is empty after normalising", () => {
    expect(textSimilarity("the of and", "cash")).toBe(0);
  });
});

describe("areaMatches", () => {
  it("places an RBIA area inside the concurrent scope area", () => {
    expect(
      areaMatches("CASH", {
        auditAreaName: "Cash Management",
        riskCategory: null,
      }),
    ).toBe(true);
    expect(
      areaMatches("ADVANCES", {
        auditAreaName: null,
        riskCategory: "Credit Risk",
      }),
    ).toBe(true);
  });

  it("does not match a different area or an empty one", () => {
    expect(
      areaMatches("CASH", {
        auditAreaName: "Loans & Advances",
        riskCategory: null,
      }),
    ).toBe(false);
    expect(
      areaMatches("CASH", { auditAreaName: null, riskCategory: null }),
    ).toBe(false);
  });

  it("matches short keywords only as whole words", () => {
    expect(
      areaMatches("EDP", {
        auditAreaName: "IT General Controls",
        riskCategory: null,
      }),
    ).toBe(true);
    expect(
      areaMatches("EDP", {
        auditAreaName: "Credit Monitoring",
        riskCategory: null,
      }),
    ).toBe(false);
  });
});

describe("amountScore", () => {
  it("bands the gap between amounts", () => {
    expect(amountScore(100000, 103000)).toBe(1);
    expect(amountScore(100000, 120000)).toBe(0.5);
    expect(amountScore(100000, 300000)).toBe(0);
    expect(amountScore(0, 0)).toBe(1);
  });

  it("is unknown when either side has no amount", () => {
    expect(amountScore(null, 5)).toBeNull();
    expect(amountScore(5, null)).toBeNull();
  });
});

describe("suggestLinks", () => {
  it("suggests the open observation the exception repeats", () => {
    const [top] = suggestLinks(exception, [candidate()]);
    expect(top.observationId).toBe("obs-1");
    expect(top.areaMatched).toBe(true);
    expect(top.amountScore).toBe(1);
    expect(top.score).toBeGreaterThan(0.6);
    expect(top.reasons).toContain("Same audit area");
  });

  it("never matches another branch or a closed observation", () => {
    expect(suggestLinks(exception, [candidate({ branchId: "b-2" })])).toEqual(
      [],
    );
    expect(suggestLinks(exception, [candidate({ status: "CLOSED" })])).toEqual(
      [],
    );
  });

  it("matches nothing for an HO-function exception (no branch)", () => {
    expect(
      suggestLinks({ ...exception, branchId: null }, [candidate()]),
    ).toEqual([]);
  });

  it("does not let area and amount alone suggest a link", () => {
    const unrelated = candidate({
      title: "Night batch log not reviewed",
      description: "CBS end-of-day batch exceptions were not signed off.",
      amount: 260000,
    });
    expect(suggestLinks(exception, [unrelated])).toEqual([]);
  });

  it("rescales weights when amounts are missing instead of penalising", () => {
    const withAmount = suggestLinks(exception, [candidate()])[0].score;
    const noAmount = suggestLinks({ ...exception, amount: null }, [
      candidate({ amount: null }),
    ])[0];
    expect(noAmount.amountScore).toBeNull();
    expect(noAmount.score).toBeGreaterThan(0.5);
    expect(Math.abs(noAmount.score - withAmount)).toBeLessThan(0.15);
  });

  it("ranks the closer candidate first and honours the limit", () => {
    const close = candidate({ id: "obs-close" });
    const looser = candidate({
      id: "obs-loose",
      title: "Vault register not maintained",
      description: "Vault cash register entries pending for retention checks.",
      amount: null,
    });
    const result = suggestLinks(exception, [looser, close], { threshold: 0.3 });
    expect(result[0].observationId).toBe("obs-close");
    expect(
      suggestLinks(exception, [looser, close], { threshold: 0.3, limit: 1 }),
    ).toHaveLength(1);
  });

  it("drops candidates under the threshold", () => {
    expect(suggestLinks(exception, [candidate()], { threshold: 0.99 })).toEqual(
      [],
    );
  });
});
