import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  resetDatabase,
  createTenant,
  createUser,
  fakeSession,
  mockSessionModule,
  integrationOwner,
  withFixtures,
} from "../../../../tests/integration/harness";

/**
 * Treasury write paths against a real database: the flag gate, the register
 * import replacing a period, SGL reconciliation, and the certification
 * maker-checker with its in-app notification.
 */

async function enableTreasury(tenantId: string) {
  await withFixtures(() =>
    integrationOwner.tenant.update({
      where: { id: tenantId },
      data: { settings: { features: ["treasury"] } },
    }),
  );
}

function csvForm(fields: Record<string, string>, csv: string, name: string) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set("file", new File([csv], name, { type: "text/csv" }));
  return fd;
}

const REGISTER_CSV = [
  "security_name,isin,slr_category,category,face_value,book_value,market_value,holding_form,rating,maturity_date",
  "7.26% GS 2033,IN0020220151,SLR,HTM,1000000,995000,,SGL,,2033-02-06",
  "7.18% GS 2037,IN0020230085,SLR,AFS,500000,498000,,SGL,,2037-07-24",
  "XYZ Bank Bond,INE000A08011,NON_SLR,AFS,200000,200000,,DEMAT,AA,",
].join("\n");

describe("treasury workflow", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("refuses writes while the treasury flag is off", async () => {
    const tenant = await createTenant();
    const cae = await createUser(tenant.id, ["CAE"]);
    mockSessionModule(
      fakeSession({ id: cae.id, tenantId: tenant.id, roles: ["CAE"] }),
    );
    const { importInvestmentRegister } = await import("../register");

    const result = await importInvestmentRegister(
      csvForm({ period: "2026-Q3" }, REGISTER_CSV, "register.csv"),
    );

    expect(result.success).toBe(false);
    expect(
      await integrationOwner.investmentRecord.count({
        where: { tenantId: tenant.id },
      }),
    ).toBe(0);
  });

  it("imports a register, replaces it on re-import, and reconciles SGL", async () => {
    const tenant = await createTenant();
    await enableTreasury(tenant.id);
    const manager = await createUser(tenant.id, ["AUDIT_MANAGER"]);
    mockSessionModule(
      fakeSession({
        id: manager.id,
        tenantId: tenant.id,
        roles: ["AUDIT_MANAGER"],
      }),
    );
    const { importInvestmentRegister } = await import("../register");
    const { runReconciliation } = await import("../reconciliation");

    const first = await importInvestmentRegister(
      csvForm({ period: "2026-Q3" }, REGISTER_CSV, "register.csv"),
    );
    expect(first).toEqual({
      success: true,
      data: { imported: 3, replaced: 0 },
    });
    const again = await importInvestmentRegister(
      csvForm({ period: "2026-Q3" }, REGISTER_CSV, "register.csv"),
    );
    expect(again).toEqual({
      success: true,
      data: { imported: 3, replaced: 3 },
    });
    expect(
      await integrationOwner.investmentRecord.count({
        where: { tenantId: tenant.id, period: "2026-Q3" },
      }),
    ).toBe(3);

    const recon = await runReconciliation(
      csvForm(
        { period: "2026-Q3", source: "SGL", statementDate: "2026-12-31" },
        "isin,face_value\nIN0020220151,1000000\nIN0020230085,400000\nIN0020240019,100\n",
        "sgl.csv",
      ),
    );
    expect(recon.success).toBe(true);
    const stored =
      await integrationOwner.treasuryReconciliation.findFirstOrThrow({
        where: { tenantId: tenant.id },
      });
    expect(stored).toMatchObject({
      matchedCount: 1,
      differenceCount: 1,
      registerOnlyCount: 0,
      statementOnlyCount: 1,
    });
    const reconciled = await integrationOwner.investmentRecord.findMany({
      where: { tenantId: tenant.id, reconciled: true },
      select: { isin: true },
    });
    expect(reconciled.map((r) => r.isin)).toEqual(["IN0020220151"]);
  });

  it("runs certification: auditor certifies, CAE is notified and reviews", async () => {
    const tenant = await createTenant();
    await enableTreasury(tenant.id);
    const auditor = await createUser(tenant.id, ["CONCURRENT_AUDITOR"]);
    const cae = await createUser(tenant.id, ["CAE"]);

    mockSessionModule(
      fakeSession({
        id: auditor.id,
        tenantId: tenant.id,
        roles: ["CONCURRENT_AUDITOR"],
      }),
    );
    let actions = await import("../certification");
    const opened = await actions.createCertification("2026-Q3");
    if (!opened.success) throw new Error(opened.error);
    const id = opened.data.id;

    const early = await actions.transitionCertification({
      id,
      transition: "certify",
    });
    expect(early.success).toBe(false);

    const { CERTIFICATION_CHECKLIST } =
      await import("@/lib/treasury-certification");
    const saved = await actions.saveCertificationChecklist({
      id,
      checklist: CERTIFICATION_CHECKLIST.map((i) => ({
        key: i.key,
        answer: "YES" as const,
        remark: "",
      })),
      auditorRemark: "Verified against SGL statement.",
    });
    expect(saved.success).toBe(true);
    const certified = await actions.transitionCertification({
      id,
      transition: "certify",
    });
    expect(certified).toEqual({ success: true, data: { status: "CERTIFIED" } });

    const bell = await integrationOwner.inAppNotification.findMany({
      where: { tenantId: tenant.id, recipientId: cae.id },
    });
    expect(bell).toHaveLength(1);
    expect(bell[0].href).toBe(`/treasury/certifications/${id}`);

    vi.resetModules();
    mockSessionModule(
      fakeSession({ id: cae.id, tenantId: tenant.id, roles: ["CAE"] }),
    );
    actions = await import("../certification");
    const reviewed = await actions.transitionCertification({
      id,
      transition: "review",
    });
    expect(reviewed).toEqual({ success: true, data: { status: "REVIEWED" } });

    const row = await integrationOwner.treasuryCertification.findFirstOrThrow({
      where: { id },
    });
    expect(row).toMatchObject({
      status: "REVIEWED",
      certifiedById: auditor.id,
      reviewedById: cae.id,
    });
  });
});
