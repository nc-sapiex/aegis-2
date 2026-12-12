import { describe, it, expect, vi } from "vitest";
import {
  lockAnnualAuditPlan,
  lockQaAssessmentCycle,
  lockTenantModules,
} from "../row-locks";
import { TENANT_A } from "@/test/factories";

const ROW = "91919191-9191-4191-8191-919191919191";

describe.each([
  ["lockAnnualAuditPlan", lockAnnualAuditPlan, "AnnualAuditPlan"],
  ["lockQaAssessmentCycle", lockQaAssessmentCycle, "QaAssessmentCycle"],
] as const)("%s", (_name, lock, table) => {
  it("locks the tenant's row FOR UPDATE on the transaction it is given", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ id: ROW }]) };

    expect(await lock(tx as never, TENANT_A, ROW)).toBe(true);

    const [sql, ...params] = tx.$queryRaw.mock.calls[0];
    const text = (sql as string[]).join("$");
    expect(text).toContain(`FROM "${table}"`);
    expect(text).toMatch(/WHERE id = \$::uuid AND "tenantId" = \$::uuid/);
    expect(text).toMatch(/FOR UPDATE\s*$/);
    expect(params).toEqual([ROW, TENANT_A]);
  });

  it("reports a row that is missing or another tenant's", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]) };
    expect(await lock(tx as never, TENANT_A, ROW)).toBe(false);
  });
});

describe("lockTenantModules", () => {
  it("locks every module row of the tenant, in id order, on the transaction it is given", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]) };

    await lockTenantModules(tx as never, TENANT_A);

    const [sql, ...params] = tx.$queryRaw.mock.calls[0];
    const text = (sql as string[]).join("$");
    expect(text).toContain('FROM "AuditModule"');
    expect(text).toMatch(
      /WHERE "tenantId" = \$::uuid\s+ORDER BY id\s+FOR UPDATE\s*$/,
    );
    expect(params).toEqual([TENANT_A]);
  });
});
