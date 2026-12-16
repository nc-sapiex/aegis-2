import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  describeBusinessLines,
  isLoanProduct,
  normalizeLoanProducts,
} from "../branch-profile";

const PACKS_DIR = join(__dirname, "../../../packs");

describe("loan product vocabulary", () => {
  it("orders and de-duplicates loan products", () => {
    expect(normalizeLoanProducts(["MSME", "GOLD", "MSME"])).toEqual([
      "GOLD",
      "MSME",
    ]);
  });

  it("recognises only vocabulary tokens", () => {
    expect(isLoanProduct("GOLD")).toBe(true);
    expect(isLoanProduct("EDUCATION")).toBe(false);
  });

  it("describes business lines with labels and keeps unknown tokens apart", () => {
    expect(
      describeBusinessLines({
        hasForex: true,
        hasCurrencyChest: false,
        hasGovtBusiness: false,
        hasLockers: true,
        hasAtm: false,
        loanProducts: ["MSME", "XYZ", "GOLD"],
      }),
    ).toEqual({
      flags: ["Forex business", "Safe deposit lockers"],
      loanProducts: ["Gold", "MSME"],
      unknown: ["XYZ"],
    });
  });

  it("every loanProducts token used by a pack is in the vocabulary", () => {
    const used = new Set<string>();
    for (const dir of readdirSync(PACKS_DIR, { withFileTypes: true })) {
      const file = join(PACKS_DIR, dir.name, "modules.yaml");
      if (!dir.isDirectory() || !existsSync(file)) continue;
      const modules = (parseYaml(readFileSync(file, "utf8")) ?? []) as {
        applicability?: { loanProducts?: { contains?: string } };
      }[];
      for (const m of modules) {
        const token = m.applicability?.loanProducts?.contains;
        if (token) used.add(token);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((t) => !isLoanProduct(t))).toEqual([]);
  });
});
