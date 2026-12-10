import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/feature-flags", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("@/data-access/audited-mutation", () => ({
  withAuditedMutation: vi.fn(),
  userActor: vi.fn(() => ({ kind: "user" })),
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { createUniverseEntity, syncBranchesToUniverse } from "../entities";
import { saveCoverage } from "../coverage";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { withAuditedMutation } from "@/data-access/audited-mutation";
import {
  BRANCH_A,
  BRANCH_B,
  TENANT_A,
  fakeDb,
  fakeSession,
} from "@/test/factories";

const ENTITY = "51515151-5151-4151-8151-515151515151";

function runWith(db: ReturnType<typeof fakeDb>) {
  vi.mocked(withAuditedMutation).mockImplementation(
    async (_actor, _action, fn) => fn(db),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ roles: ["SYSTEM_ADMIN"] }) as never,
  );
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
});

describe("createUniverseEntity", () => {
  it("refuses a read-only role", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["RISK_HEAD"] }) as never,
    );
    const result = await createUniverseEntity({
      entityType: "VENDOR",
      name: "Cash management agency",
    });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("refuses when the module flag is off", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValue(false);
    const result = await createUniverseEntity({
      entityType: "VENDOR",
      name: "Cash management agency",
    });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });

  it("creates the entity type's default coverage rows", async () => {
    const create = vi.fn().mockResolvedValue({ id: ENTITY });
    runWith(fakeDb({ auditUniverseEntity: { create } }));

    const result = await createUniverseEntity({
      entityType: "HO_DEPARTMENT",
      name: "Treasury Department",
    });

    expect(result).toEqual({ success: true, data: { id: ENTITY } });
    expect(create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT_A,
      entityType: "HO_DEPARTMENT",
      coverages: {
        create: [
          { tenantId: TENANT_A, auditType: "RBIA", surpriseRequired: false },
        ],
      },
    });
  });

  it("marks internal inspection as surprise", async () => {
    const create = vi.fn().mockResolvedValue({ id: ENTITY });
    runWith(fakeDb({ auditUniverseEntity: { create } }));

    await createUniverseEntity({
      entityType: "CHANNEL",
      name: "Internet Banking Channel",
      auditTypes: ["IS_AUDIT", "INTERNAL_INSPECTION", "IS_AUDIT"],
    });

    expect(create.mock.calls[0][0].data.coverages.create).toEqual([
      { tenantId: TENANT_A, auditType: "IS_AUDIT", surpriseRequired: false },
      {
        tenantId: TENANT_A,
        auditType: "INTERNAL_INSPECTION",
        surpriseRequired: true,
      },
    ]);
  });

  it("maps a duplicate name to a readable error", async () => {
    runWith(
      fakeDb({
        auditUniverseEntity: {
          create: vi.fn().mockRejectedValue({ code: "P2002" }),
        },
      }),
    );
    const result = await createUniverseEntity({
      entityType: "VENDOR",
      name: "Core banking vendor",
    });
    expect(result).toEqual({
      success: false,
      error: "An entity of this type with this name already exists.",
    });
  });
});

describe("syncBranchesToUniverse", () => {
  it("adds only branches not yet in the universe", async () => {
    const lastAudit = new Date("2025-08-01T00:00:00.000Z");
    const create = vi.fn().mockResolvedValue({});
    const db = fakeDb({
      branch: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: BRANCH_A,
            code: "BR001",
            name: "Fort Main",
            lastAuditDate: null,
            lastAuditRating: null,
          },
          {
            id: BRANCH_B,
            code: "BR002",
            name: "Bhandup",
            lastAuditDate: lastAudit,
            lastAuditRating: "GOOD",
          },
        ]),
      },
      auditUniverseEntity: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { branchId: BRANCH_A, name: "BR001 - Fort Main" },
          ]),
        create,
      },
    });
    runWith(db);

    const result = await syncBranchesToUniverse();

    expect(result).toEqual({ success: true, data: { created: 1, skipped: 1 } });
    expect(db.branch.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT_A,
    });
    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      entityType: "BRANCH",
      name: "BR002 - Bhandup",
      branchId: BRANCH_B,
    });
    expect(data.coverages.create[0]).toMatchObject({
      auditType: "RBIA",
      lastAuditDate: lastAudit,
      lastAuditRating: "GOOD",
    });
    expect(data.coverages.create[1]).toMatchObject({
      auditType: "INTERNAL_INSPECTION",
      surpriseRequired: true,
    });
  });
});

describe("saveCoverage", () => {
  const input = {
    entityId: ENTITY,
    auditType: "CONCURRENT" as const,
    frequencyOverride: null,
    surpriseRequired: false,
    lastAuditDate: "2026-11-30",
  };

  function coverageDb(existing: { id: string } | null) {
    return fakeDb({
      auditUniverseEntity: {
        findFirst: vi.fn().mockResolvedValue({ id: ENTITY }),
      },
      auditUniverseCoverage: {
        findFirst: vi.fn().mockResolvedValue(existing),
        update: vi.fn().mockResolvedValue({ id: "cov-1" }),
        create: vi.fn().mockResolvedValue({ id: "cov-2" }),
      },
    });
  }

  it("updates the existing row for that audit type", async () => {
    const db = coverageDb({ id: "cov-1" });
    runWith(db);
    const result = await saveCoverage(input);
    expect(result).toEqual({ success: true, data: { id: "cov-1" } });
    expect(db.auditUniverseCoverage.update.mock.calls[0][0]).toMatchObject({
      where: { id: "cov-1" },
      data: { lastAuditDate: new Date("2026-11-30T00:00:00.000Z") },
    });
    expect(db.auditUniverseCoverage.create).not.toHaveBeenCalled();
  });

  it("creates a row for a new audit type", async () => {
    const db = coverageDb(null);
    runWith(db);
    const result = await saveCoverage(input);
    expect(result).toEqual({ success: true, data: { id: "cov-2" } });
    expect(db.auditUniverseCoverage.create.mock.calls[0][0].data).toMatchObject(
      {
        tenantId: TENANT_A,
        entityId: ENTITY,
        auditType: "CONCURRENT",
      },
    );
  });

  it("rejects a malformed date", async () => {
    const result = await saveCoverage({
      ...input,
      lastAuditDate: "30/11/2026",
    });
    expect(result.success).toBe(false);
    expect(withAuditedMutation).not.toHaveBeenCalled();
  });
});
