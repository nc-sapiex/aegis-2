/**
 * IRAC run log immutability — static analysis (SDD NFR p.72: "immutable logs
 * for IRAC engine inputs/outputs").
 *
 * A completed IracRun, its positions and exceptions, and the import it read
 * are written once and never changed. No source file outside tests may call
 * an update, upsert or delete verb on those models. Triage state for an
 * exception, when it comes, belongs in its own table (or the issue register),
 * not in an edit of the run's output. The database-level wall for IracRun,
 * IracPosition and IracException is prisma/sql/095_append_only_tables.sql.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const MODELS = [
  "iracImport",
  "iracLoanRecord",
  "iracRun",
  "iracPosition",
  "iracException",
];
const WRITE_VERB = new RegExp(
  `\\.(${MODELS.join("|")})\\s*\\.\\s*(update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\\s*\\(`,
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

describe("IRAC run log immutability", () => {
  it("no source file updates or deletes IRAC imports, runs, positions or exceptions", () => {
    const files = walk(join(process.cwd(), "src"));
    expect(files.length).toBeGreaterThan(100);
    const offenders = files
      .filter((f) => WRITE_VERB.test(readFileSync(f, "utf-8")))
      .map((f) => relative(process.cwd(), f));
    expect(offenders).toEqual([]);
  });

  it("the pattern catches a write", () => {
    expect(WRITE_VERB.test("await tx.iracRun.update({ where })")).toBe(true);
    expect(WRITE_VERB.test("db.iracPosition.deleteMany({})")).toBe(true);
    expect(WRITE_VERB.test("tx.iracRun.create({ data })")).toBe(false);
  });
});
