import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTenant,
  createUser,
  fakeSession,
  integrationOwner,
  mockSessionModule,
  resetDatabase,
  withFixtures,
} from "../../../../tests/integration/harness";

/**
 * M20 policy library end to end against a real database (RLS on, triggers
 * attached): a policy gets two approved versions, the first is closed off
 * when the second takes effect, the next review date follows the approval,
 * and the reminder job notifies the owner once per stage.
 *
 * Written for CI; not run locally (see CLAUDE.md on integration runs).
 */

async function enableGovernance(tenantId: string) {
  await withFixtures(() =>
    integrationOwner.tenant.update({
      where: { id: tenantId },
      data: { settings: { features: ["governance"] } },
    }),
  );
}

function versionForm(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe("policy library", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.resetModules();
  });

  it("versions a policy, rolls the review date and reminds the owner", async () => {
    const tenant = await createTenant();
    await enableGovernance(tenant.id);
    const cae = await createUser(tenant.id, ["CAE"]);
    const owner = await createUser(tenant.id, ["AUDIT_MANAGER"]);
    mockSessionModule(
      fakeSession({ id: cae.id, tenantId: tenant.id, roles: ["CAE"] }),
    );

    const { createPolicy, updatePolicy, uploadPolicyVersion } =
      await import("../policies");

    const created = await createPolicy({
      name: "Credit Policy",
      category: "CREDIT",
      ownerId: owner.id,
      reviewFrequencyMonths: 12,
    });
    expect(created.success).toBe(true);
    if (!created.success) return;
    const policyId = created.data.id;

    const v1 = await uploadPolicyVersion(
      versionForm({
        policyId,
        version: "1.0",
        approvalDate: "2025-04-10",
        effectiveFrom: "2025-04-15",
        boardMinutesRef: "BM/2025/04",
      }),
    );
    expect(v1.success).toBe(true);

    const v2 = await uploadPolicyVersion(
      versionForm({
        policyId,
        version: "2.0",
        approvalDate: "2026-01-20",
        effectiveFrom: "2026-02-01",
        changeSummary: "Revised exposure limits",
      }),
    );
    expect(v2).toEqual({
      success: true,
      data: expect.objectContaining({ reviewDueDate: "2027-01-20" }),
    });

    // An earlier effective date than the current version is refused.
    const stale = await uploadPolicyVersion(
      versionForm({
        policyId,
        version: "1.5",
        approvalDate: "2025-06-01",
        effectiveFrom: "2025-06-01",
      }),
    );
    expect(stale.success).toBe(false);

    const versions = await integrationOwner.policyVersion.findMany({
      where: { policyId },
      orderBy: { effectiveFrom: "asc" },
    });
    expect(versions.map((v) => v.version)).toEqual(["1.0", "2.0"]);
    expect(versions[0].effectiveTo?.toISOString().slice(0, 10)).toBe(
      "2026-01-31",
    );
    expect(versions[1].effectiveTo).toBeNull();

    const policy = await integrationOwner.policyDocument.findUniqueOrThrow({
      where: { id: policyId },
    });
    expect(policy).toMatchObject({ version: "2.0", status: "APPROVED" });

    // Bring the review date within 7 days of the real clock (dedupe compares
    // against the row's database createdAt): one reminder to the owner, and
    // running the job again sends nothing new.
    const now = new Date();
    const dueSoon = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const moved = await updatePolicy({
      policyId,
      ownerId: owner.id,
      category: "CREDIT",
      reviewFrequencyMonths: 12,
      reviewDueDate: dueSoon,
    });
    expect(moved.success).toBe(true);

    const { remindTenant } = await import("@/jobs/governance-reminders");
    expect(await remindTenant(tenant.id, now)).toBe(1);
    expect(await remindTenant(tenant.id, now)).toBe(0);

    const notes = await integrationOwner.inAppNotification.findMany({
      where: { tenantId: tenant.id },
    });
    expect(notes).toEqual([
      expect.objectContaining({
        recipientId: owner.id,
        type: "policy.review_due_7",
        href: `/governance/policies/${policyId}`,
      }),
    ]);
  });

  it("refuses writes while the governance module is off", async () => {
    const tenant = await createTenant();
    const cae = await createUser(tenant.id, ["CAE"]);
    mockSessionModule(
      fakeSession({ id: cae.id, tenantId: tenant.id, roles: ["CAE"] }),
    );
    const { createPolicy } = await import("../policies");
    const result = await createPolicy({
      name: "IT Policy",
      category: "IT",
      ownerId: null,
      reviewFrequencyMonths: 12,
    });
    expect(result.success).toBe(false);
    expect(
      await integrationOwner.policyDocument.count({
        where: { tenantId: tenant.id },
      }),
    ).toBe(0);
  });

  it("keeps the ACB member read-only", async () => {
    const tenant = await createTenant();
    await enableGovernance(tenant.id);
    const acb = await createUser(tenant.id, ["ACB_MEMBER"]);
    mockSessionModule(
      fakeSession({ id: acb.id, tenantId: tenant.id, roles: ["ACB_MEMBER"] }),
    );
    const { saveCommittee } = await import("../committees");
    const result = await saveCommittee({
      name: "Audit Committee of the Board",
      committeeType: "ACB",
      quorum: 3,
      meetingFrequency: "QUARTERLY",
      minMeetingsPerYear: 4,
    });
    expect(result.success).toBe(false);
  });
});
