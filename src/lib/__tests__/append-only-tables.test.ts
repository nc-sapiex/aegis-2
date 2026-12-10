/**
 * Append-only tables — static analysis.
 *
 * prisma/sql/095_append_only_tables.sql turns UPDATE and DELETE on every
 * APPEND_ONLY_TABLES table into a no-op. An application write that tried one
 * would succeed silently and change nothing, so no source file may call an
 * update, upsert or delete verb on those models.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { APPEND_ONLY_TABLES } from "../../../prisma/sql/manifest";

const models = APPEND_ONLY_TABLES.map((t) => t[0].toLowerCase() + t.slice(1));
const WRITE_VERB = new RegExp(
  `\\.(${models.join("|")})\\s*\\.\\s*(update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\\s*\\(`,
);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (["__tests__", "__integration__", "generated"].includes(entry))
        continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

describe("append-only tables", () => {
  it("no source file updates or deletes an append-only table", () => {
    const files = walk(join(process.cwd(), "src"));
    expect(files.length).toBeGreaterThan(100);
    const offenders = files
      .filter((f) => WRITE_VERB.test(readFileSync(f, "utf-8")))
      .map((f) => relative(process.cwd(), f));
    expect(offenders).toEqual([]);
  });

  it("the pattern catches a write to every append-only model", () => {
    for (const model of models) {
      expect(WRITE_VERB.test(`tx.${model}.update({ where })`)).toBe(true);
      expect(WRITE_VERB.test(`db.${model}.deleteMany({})`)).toBe(true);
      expect(WRITE_VERB.test(`tx.${model}.create({ data })`)).toBe(false);
    }
  });
});
