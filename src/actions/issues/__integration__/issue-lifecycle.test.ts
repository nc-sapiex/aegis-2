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
 * M12 end to end through the server actions: promote an observation, assign
 * an owner, plan with weighted milestones, partial closure, then closure
 * maker-checker. Written for CI (the harness resets the database).
 */

type Identity = { id: string; tenantId: string; roles: string[] };

async function as(user: Identity) {
  vi.resetModules();
  mockSessionModule(fakeSession(user));
  const issues = await import("../issues");
  const plans = await import("../action-plans");
  return { ...issues, ...plans };
}

async function seed() {
  const tenant = await createTenant("Issue Bank");
  await withFixtures(() =>
    integrationOwner.tenant.update({
      where: { id: tenant.id },
      data: { settings: { features: ["issues"] } },
    }),
  );
  const maker = await createUser(tenant.id, ["CAE"]);
  const checker = await createUser(tenant.id, ["AUDIT_MANAGER"]);
  // ZONAL_AUDITOR holds issue:read but not issue:manage — a pure owner.
  const owner = await createUser(tenant.id, ["ZONAL_AUDITOR"]);

  const observation = await withFixtures(async () => {
    const branch = await integrationOwner.branch.create({
      data: {
        tenantId: tenant.id,
        code: "BR-001",
        name: "Main",
        city: "Pune",
        state: "MH",
      },
      select: { id: true },
    });
    const auditModule = await integrationOwner.auditModule.create({
      data: {
        tenantId: tenant.id,
        code: "CRD",
        name: "Credit",
        domain: "CREDIT",
        kinds: ["CHECKLIST"],
        applicability: {},
      },
      select: { id: true },
    });
    return integrationOwner.observation.create({
      data: {
        tenantId: tenant.id,
        title: "KYC refresh overdue on 42 accounts",
        description: "Periodic KYC updation not done.",
        pertainsTo: "OPERATIONS",
        recommendation: "Complete re-KYC and fix the CBS alert.",
        severity: "HIGH",
        status: "ISSUED",
        branchId: branch.id,
        moduleId: auditModule.id,
        createdById: maker.id,
      },
      select: { id: true },
    });
  });

  const id = (u: { id: string }, roles: string[]): Identity => ({
    id: u.id,
    tenantId: tenant.id,
    roles,
  });
  return {
    tenantId: tenant.id,
    observationId: observation.id,
    maker: id(maker, ["CAE"]),
    checker: id(checker, ["AUDIT_MANAGER"]),
    owner: id(owner, ["ZONAL_AUDITOR"]),
  };
}

function iso(daysFromNow: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

describe("issue lifecycle", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("promotes, plans, partially closes and closes under maker-checker", async () => {
    const f = await seed();

    // Promote the observation (maker).
    let actions = await as(f.maker);
    const promoted = await actions.promoteObservationToIssue({
      observationId: f.observationId,
    });
    expect(promoted.success).toBe(true);
    if (!promoted.success) return;
    const issueId = promoted.data.id;
    expect(promoted.data.issueCode).toMatch(/^ISS-\d{4}-0001$/);

    const again = await actions.promoteObservationToIssue({
      observationId: f.observationId,
    });
    expect(again.success).toBe(false);

    // Assign the owner; they are notified in-app.
    expect(
      (await actions.assignIssueOwner({ issueId, ownerId: f.owner.id }))
        .success,
    ).toBe(true);

    // Plan with two weighted milestones.
    const plan = await actions.createActionPlan({
      issueId,
      title: "Re-KYC the 42 accounts",
      description: "Branch to collect documents and update CBS.",
      priority: "IMMEDIATE",
      ownerId: f.owner.id,
      dueDate: iso(30),
    });
    expect(plan.success).toBe(true);
    if (!plan.success) return;
    expect(
      (
        await integrationOwner.issue.findUniqueOrThrow({
          where: { id: issueId },
        })
      ).status,
    ).toBe("ACTION_PLANNED");

    for (const [title, weightPct, days] of [
      ["Documents collected", 60, 10],
      ["CBS updated", 40, 20],
    ] as const) {
      const added = await actions.addMilestone({
        actionPlanId: plan.data.id,
        title,
        targetDate: iso(days),
        weightPct,
      });
      expect(added.success).toBe(true);
    }
    const tooMuch = await actions.addMilestone({
      actionPlanId: plan.data.id,
      title: "Over-allocated",
      targetDate: iso(25),
      weightPct: 1,
    });
    expect(tooMuch.success).toBe(false);

    const notes = await integrationOwner.inAppNotification.findMany({
      where: { tenantId: f.tenantId, recipientId: f.owner.id },
      select: { type: true, href: true },
    });
    expect(notes.map((n) => n.type).sort()).toEqual([
      "action_plan.assigned",
      "issue.assigned",
    ]);
    expect(notes.every((n) => n.href === `/issues/${issueId}`)).toBe(true);

    // The plan owner moves milestones.
    const milestones = await integrationOwner.actionPlanMilestone.findMany({
      where: { actionPlanId: plan.data.id },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    });
    actions = await as(f.owner);
    expect(
      (
        await actions.setMilestoneStatus({
          milestoneId: milestones[0].id,
          status: "COMPLETED",
        })
      ).success,
    ).toBe(true);
    let issue = await integrationOwner.issue.findUniqueOrThrow({
      where: { id: issueId },
      include: { actionPlans: true },
    });
    expect(issue.status).toBe("IN_PROGRESS");
    expect(issue.actionPlans[0].completionPct).toBe(60);

    // The owner cannot request closure (no issue:manage).
    expect(
      (await actions.requestIssueClosure({ issueId, remarks: "Done" })).success,
    ).toBe(false);

    expect(
      (
        await actions.setMilestoneStatus({
          milestoneId: milestones[1].id,
          status: "COMPLETED",
        })
      ).success,
    ).toBe(true);
    issue = await integrationOwner.issue.findUniqueOrThrow({
      where: { id: issueId },
      include: { actionPlans: true },
    });
    expect(issue.status).toBe("PARTIALLY_CLOSED");
    expect(issue.actionPlans[0].status).toBe("COMPLETED");

    // Maker requests closure, then cannot approve it.
    actions = await as(f.maker);
    expect(
      (
        await actions.requestIssueClosure({
          issueId,
          remarks: "Verified CBS KYC dates for all 42 accounts.",
        })
      ).success,
    ).toBe(true);
    const selfApprove = await actions.approveIssueClosure({ issueId });
    expect(selfApprove.success).toBe(false);

    // A different manager approves.
    actions = await as(f.checker);
    const approved = await actions.approveIssueClosure({
      issueId,
      remarks: "Sample of 10 re-checked.",
    });
    expect(approved).toEqual({ success: true, data: { id: issueId } });
    issue = await integrationOwner.issue.findUniqueOrThrow({
      where: { id: issueId },
      include: { actionPlans: true },
    });
    expect(issue.status).toBe("CLOSED");
    expect(issue.closedById).toBe(f.checker.id);
    expect(issue.closureRequestedById).toBe(f.maker.id);
  });

  it("refuses writes while the module flag is off", async () => {
    const f = await seed();
    await withFixtures(() =>
      integrationOwner.tenant.update({
        where: { id: f.tenantId },
        data: { settings: {} },
      }),
    );
    const actions = await as(f.maker);
    const result = await actions.promoteObservationToIssue({
      observationId: f.observationId,
    });
    expect(result.success).toBe(false);
    expect(await integrationOwner.issue.count()).toBe(0);
  });
});
