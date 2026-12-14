import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { lintPack } from "../lint";
import {
  PackModuleFileSchema,
  PackNodeFileSchema,
  PackPopulationSchemaFileSchema,
  PackQuestionFileSchema,
} from "../schema";
import type { PackFiles, PackManifest } from "../types";

// Core areas whose library counterparts are branch-gated and whose scraped
// statements do not match their names (spec §3). They stay on.
const SCRAPED_AREAS_KEPT_ON = [
  "ATM",
  "FEMA_COMPLIANCE",
  "FOREIGN_EXCHANGE",
  "GOLD_LOANS",
  "GOVERNMENT_BUSINESS",
  "GOVERNMENT_TRANSACTIONS",
  "LOCKERS_SAFE_DEPOSIT",
  "NON_FUND_BASED",
  "PENSION",
  "RETAIL_ASSETS",
  "TRADE_FINANCE",
];

/**
 * Checks every pack under packs/ against the content pack library contract
 * (docs/superpowers/specs/2026-12-09-content-pack-library-design.md §6–7).
 * `core` and `example-forex` predate the contract: they take part in the
 * global code-uniqueness check only.
 */

const PACKS_DIR = join(__dirname, "../../../../packs");
const LEGACY_PACKS = new Set(["core", "example-forex"]);
const DOMAINS = new Set([
  "CREDIT",
  "DEPOSITS",
  "FOREX",
  "CASH",
  "KYC",
  "IT",
  "HR",
  "ADMIN",
  "GOVT",
  "TREASURY",
  "OTHER",
]);
const BOOLEAN_KEYS = new Set([
  "hasForex",
  "hasCurrencyChest",
  "hasGovtBusiness",
  "hasLockers",
  "hasAtm",
]);
const LOAN_PRODUCTS = new Set([
  "HOUSING",
  "GOLD",
  "TERM",
  "CC_OD",
  "VEHICLE",
  "PERSONAL",
  "MSME",
  "LAD",
  "NFB",
]);
const CANONICAL_COLUMNS = [
  "recordKey",
  "displayName",
  "amount",
  "date",
  "classification",
];
const MAX_CRITICAL_PER_MODULE = 4;

function readYaml(dir: string, file: string, optional = false): unknown {
  const path = join(dir, file);
  if (!existsSync(path)) {
    if (optional) return [];
    throw new Error(`${path} is missing`);
  }
  return parseYaml(readFileSync(path, "utf8")) ?? [];
}

function loadPack(id: string): PackFiles {
  const dir = join(PACKS_DIR, id);
  const manifest = readYaml(dir, "manifest.yaml") as Omit<
    PackManifest,
    "contentHash" | "signature"
  >;
  return {
    manifest: { ...manifest, contentHash: "0".repeat(64), signature: "" },
    modules: PackModuleFileSchema.parse(readYaml(dir, "modules.yaml")),
    nodes: PackNodeFileSchema.parse(readYaml(dir, "nodes.yaml")),
    questions: PackQuestionFileSchema.parse(
      readYaml(dir, "questions.yaml", true),
    ),
    populationSchemas: PackPopulationSchemaFileSchema.parse(
      readYaml(dir, "population-schemas.yaml", true),
    ),
  };
}

const packIds = readdirSync(PACKS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("."))
  .map((d) => d.name)
  .sort();
const libraryPackIds = packIds.filter((id) => !LEGACY_PACKS.has(id));

describe.each(libraryPackIds)("library pack %s", (id) => {
  const pack = loadPack(id);
  const moduleCodes = pack.modules.map((m) => m.code);

  it("manifest id matches its directory and provides equals its module codes", () => {
    expect(pack.manifest.id).toBe(id);
    expect([...pack.manifest.provides].sort()).toEqual([...moduleCodes].sort());
    expect(pack.manifest.requiresFramework).toBe("^2.0.0");
  });

  it("passes lintPack", () => {
    expect(lintPack(pack)).toEqual({ ok: true });
  });

  it("uses only ModuleDomain values and known applicability keys", () => {
    for (const mod of pack.modules) {
      expect(DOMAINS.has(mod.domain), `${mod.code} domain ${mod.domain}`).toBe(
        true,
      );
      for (const [key, value] of Object.entries(mod.applicability)) {
        if (key === "loanProducts") {
          const token = (value as { contains?: unknown }).contains;
          expect(
            LOAN_PRODUCTS.has(token as string),
            `${mod.code} loanProducts token ${String(token)}`,
          ).toBe(true);
        } else {
          expect(BOOLEAN_KEYS.has(key), `${mod.code} key ${key}`).toBe(true);
          expect(typeof value).toBe("boolean");
        }
      }
    }
  });

  it("each module is one root, sections at depth 2, statements at depth 3", () => {
    const byPath = new Map(pack.nodes.map((n) => [n.path, n]));
    const childCount = new Map<string, number>();
    for (const node of pack.nodes) {
      const parent = node.path.includes("/")
        ? node.path.slice(0, node.path.lastIndexOf("/"))
        : null;
      if (parent) childCount.set(parent, (childCount.get(parent) ?? 0) + 1);
    }

    for (const node of pack.nodes) {
      const where = `${id}: ${node.code}`;
      expect(node.path.endsWith(node.code), `${where} path ends in code`).toBe(
        true,
      );
      const segments = node.path.split("/");
      expect(node.depth, `${where} depth`).toBe(segments.length);
      expect(segments[0], `${where} root segment`).toBe(node.moduleCode);
      expect(
        node.code.startsWith(node.moduleCode),
        `${where} code prefix`,
      ).toBe(true);

      if (node.depth === 1) {
        expect(node.code, `${where} root code`).toBe(node.moduleCode);
        expect(node.isLeaf, `${where} root is not a leaf`).toBe(false);
      } else if (node.depth === 2) {
        expect(node.code, `${where} section code`).toMatch(
          new RegExp(`^${escape(node.moduleCode)}-[A-Z]{3}$`),
        );
        expect(node.isLeaf, `${where} section is not a leaf`).toBe(false);
      } else if (node.depth === 3) {
        expect(node.code, `${where} statement code`).toMatch(
          new RegExp(`^${escape(node.moduleCode)}-[A-Z]{3}-\\d{2}$`),
        );
        expect(node.isLeaf, `${where} statement is a leaf`).toBe(true);
      } else {
        throw new Error(`${where} depth ${node.depth} outside 1..3`);
      }

      if (node.depth > 1) {
        const parent = node.path.slice(0, node.path.lastIndexOf("/"));
        expect(byPath.has(parent), `${where} parent ${parent} exists`).toBe(
          true,
        );
      }
      const children = childCount.get(node.path) ?? 0;
      if (node.isLeaf) expect(children, `${where} leaf has children`).toBe(0);
      else
        expect(children, `${where} non-leaf has no children`).toBeGreaterThan(
          0,
        );
    }

    for (const code of moduleCodes) {
      expect(byPath.has(code), `${id}: module ${code} has a root node`).toBe(
        true,
      );
    }
  });

  it("section weights under each module sum to 1.0", () => {
    for (const code of moduleCodes) {
      const sum = pack.nodes
        .filter((n) => n.moduleCode === code && n.depth === 2)
        .reduce((s, n) => s + n.weight, 0);
      expect(
        Math.abs(sum - 1),
        `${code} section weights sum ${sum}`,
      ).toBeLessThan(0.011);
    }
  });

  it(`flags at most ${MAX_CRITICAL_PER_MODULE} critical statements per module`, () => {
    for (const code of moduleCodes) {
      const critical = pack.nodes.filter(
        (n) => n.moduleCode === code && n.isLeaf && n.isCritical,
      ).length;
      expect(critical, `${code} critical statements`).toBeLessThanOrEqual(
        MAX_CRITICAL_PER_MODULE,
      );
    }
  });

  it("question codes follow <MODULE>-QNN and text is unique per module", () => {
    const seen = new Set<string>();
    for (const q of pack.questions) {
      expect(q.code, q.code).toMatch(
        new RegExp(`^${escape(q.moduleCode)}-Q\\d{2}$`),
      );
      const key = `${q.moduleCode}::${q.text.trim()}`;
      expect(seen.has(key), `${q.code} duplicate text`).toBe(false);
      seen.add(key);
    }
  });

  it("population schemas map all five canonical columns and their module samples populations", () => {
    for (const ps of pack.populationSchemas) {
      expect(Object.keys(ps.columnMapping).sort()).toEqual(
        [...CANONICAL_COLUMNS].sort(),
      );
      const mod = pack.modules.find((m) => m.code === ps.moduleCode);
      expect(mod?.kinds).toContain("POPULATION_SAMPLE");
    }
    for (const mod of pack.modules) {
      if (mod.kinds.includes("POPULATION_SAMPLE")) {
        expect(
          pack.populationSchemas.some((p) => p.moduleCode === mod.code),
          `${mod.code} needs a population schema`,
        ).toBe(true);
        expect(
          pack.questions.some((q) => q.moduleCode === mod.code),
          `${mod.code} needs per-record questions`,
        ).toBe(true);
      }
    }
  });

  it("cites no single bank's internal circulars", () => {
    const text = JSON.stringify(pack);
    expect(text).not.toMatch(/IDBI/i);
  });
});

describe("pack library as a whole", () => {
  it("module, node and question codes are unique across every pack", () => {
    const owners = {
      module: new Map<string, string>(),
      node: new Map<string, string>(),
      question: new Map<string, string>(),
    };
    const clashes: string[] = [];
    const claim = (kind: keyof typeof owners, code: string, id: string) => {
      const prior = owners[kind].get(code);
      if (prior !== undefined)
        clashes.push(`${kind} ${code}: ${prior} and ${id}`);
      else owners[kind].set(code, id);
    };
    for (const id of packIds) {
      const pack = loadPack(id);
      pack.modules.forEach((m) => claim("module", m.code, id));
      pack.nodes.forEach((n) => claim("node", n.code, id));
      pack.questions.forEach((q) => claim("question", q.code, id));
    }
    expect(clashes).toEqual([]);
  });

  it("replaces names only core module codes, and every core area except placeholders and housing is replaced", () => {
    const coreCodes = new Set(loadPack("core").modules.map((m) => m.code));
    const replaced = new Set<string>();
    const unknown: string[] = [];
    for (const id of libraryPackIds) {
      for (const mod of loadPack(id).modules) {
        for (const code of mod.replaces ?? []) {
          if (coreCodes.has(code)) replaced.add(code);
          else unknown.push(`${id}/${mod.code} -> ${code}`);
        }
      }
    }
    expect(unknown).toEqual([]);
    // Spec §5: placeholders with no content are dropped, housing stays in core.
    // Spec §3: the scraped areas below hold statements unrelated to their
    // names, and their library counterparts are branch-gated, so nothing
    // replaces them until core 2.0.0 retires the scraped areas (§9 item 3).
    const notReplaced = new Set([
      "AREA_37",
      "AREA_38",
      "OTHER",
      "MISCELLANEOUS",
      "CRD-HLN",
      ...SCRAPED_AREAS_KEPT_ON,
    ]);
    const uncovered = [...coreCodes].filter(
      (c) => !replaced.has(c) && !notReplaced.has(c),
    );
    expect(uncovered).toEqual([]);
  });

  // A branch-gated module covers only some branches, while every core area
  // applies to all of them; and the scraped areas it would map to hold other
  // content (spec §3). So no gated module may declare `replaces`.
  it("no branch-gated library module declares replaces", () => {
    const gatedWithReplaces: string[] = [];
    for (const id of libraryPackIds) {
      for (const mod of loadPack(id).modules) {
        const gated = Object.keys(mod.applicability ?? {}).length > 0;
        if (gated && (mod.replaces ?? []).length > 0) {
          gatedWithReplaces.push(`${id}/${mod.code}`);
        }
      }
    }
    expect(gatedWithReplaces).toEqual([]);
  });

  it("catalog.json lists every pack directory and nothing else", () => {
    const catalog = JSON.parse(
      readFileSync(join(PACKS_DIR, "catalog.json"), "utf8"),
    ) as Array<{ packCode: string; version: string; name: string }>;
    expect(catalog.map((e) => e.packCode).sort()).toEqual(packIds);
    for (const entry of catalog) {
      const manifest = readYaml(
        join(PACKS_DIR, entry.packCode),
        "manifest.yaml",
      ) as {
        version: string;
      };
      expect(entry.version, entry.packCode).toBe(manifest.version);
    }
  });
});

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
