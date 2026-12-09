import { describe, expect, it } from "vitest";
import { NotificationType } from "@/generated/prisma/enums";
import { notificationCopy } from "@/lib/notification-copy";

const OBS = "3f1d2c4b-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const ENG = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const REQ = "11111111-2222-4333-8444-555555555555";

const observationPayload = {
  observationId: OBS,
  observationTitle: "Cash register not balanced",
  severity: "HIGH",
  branchName: "Andheri",
  dueDate: "2026-12-20T00:00:00.000Z",
};

describe("notificationCopy", () => {
  it("OBSERVATION_ASSIGNED links the assignee to the auditee screen", () => {
    const copy = notificationCopy("OBSERVATION_ASSIGNED", observationPayload);
    expect(copy?.title).toBe(
      "Observation assigned: Cash register not balanced, Andheri",
    );
    expect(copy?.body).toContain("HIGH");
    expect(copy?.body).toContain("Due ");
    expect(copy?.href).toBe(`/auditee/${OBS}`);
  });

  it("RESPONSE_SUBMITTED links the auditor to the finding", () => {
    const copy = notificationCopy("RESPONSE_SUBMITTED", {
      ...observationPayload,
      responseType: "CLARIFICATION",
    });
    expect(copy?.title).toBe(
      "Response submitted: Cash register not balanced, Andheri",
    );
    expect(copy?.href).toBe(`/findings/${OBS}`);
  });

  it.each([
    ["DEADLINE_REMINDER_7D", "7 days"],
    ["DEADLINE_REMINDER_3D", "3 days"],
    ["DEADLINE_REMINDER_1D", "1 day"],
  ])("%s says how long is left and links to the auditee screen", (type, d) => {
    const copy = notificationCopy(type, observationPayload);
    expect(copy?.title).toBe(
      `Response due in ${d}: Cash register not balanced, Andheri`,
    );
    expect(copy?.href).toBe(`/auditee/${OBS}`);
  });

  it("DEADLINE_REMINDER_7D with a compliance-item payload links to compliance", () => {
    const copy = notificationCopy("DEADLINE_REMINDER_7D", {
      subject: "Compliance overdue: ",
      complianceItemId: "ci-1",
      escalationLevel: 1,
      observationTitle: "KYC gaps",
      branchName: "Dadar",
      daysOverdue: 16,
    });
    expect(copy).toEqual({
      title: "Compliance overdue: KYC gaps, Dadar",
      body: "16 days overdue · Escalation level 1",
      href: "/compliance",
    });
  });

  it("OVERDUE_ESCALATION sends auditors to the finding, the assignee to the auditee screen", () => {
    const payload = { ...observationPayload, overdueDays: 4 };
    const auditor = notificationCopy("OVERDUE_ESCALATION", payload);
    expect(auditor?.title).toBe("Overdue: Cash register not balanced, Andheri");
    expect(auditor?.body).toBe("4 days past due · HIGH");
    expect(auditor?.href).toBe(`/findings/${OBS}`);

    const assignee = notificationCopy("OVERDUE_ESCALATION", payload, {
      audience: "auditee",
    });
    expect(assignee?.href).toBe(`/auditee/${OBS}`);
  });

  it("OVERDUE_ESCALATION with a compliance-item payload links to compliance", () => {
    const copy = notificationCopy("OVERDUE_ESCALATION", {
      complianceItemId: "ci-2",
      escalationLevel: 3,
      observationTitle: "KYC gaps",
      branchName: "Dadar",
      daysOverdue: 91,
    });
    expect(copy?.href).toBe("/compliance");
    expect(copy?.body).toBe("91 days overdue · Escalation level 3");
  });

  it("REQUISITION_SENT links to the auditee requisition page", () => {
    const copy = notificationCopy("REQUISITION_SENT", {
      requisitionId: REQ,
      engagementId: ENG,
      branchName: "Andheri",
      dueDate: "2026-12-20T00:00:00.000Z",
    });
    expect(copy?.title).toBe("Data requisition received for Andheri");
    expect(copy?.body).toMatch(/^Due /);
    expect(copy?.href).toBe(`/auditee/requisitions/${REQ}`);
  });

  it("AUDIT_CHAIN_TAMPER_DETECTED links to the audit chain admin page", () => {
    const copy = notificationCopy("AUDIT_CHAIN_TAMPER_DETECTED", {
      firstBadSequence: "42",
    });
    expect(copy).toEqual({
      title: "Audit log integrity check failed",
      body: "First broken entry: #42",
      href: "/admin/audit-chain",
    });
  });

  it("BM_BATCH_OVERDUE links to the engagement", () => {
    const copy = notificationCopy("BM_BATCH_OVERDUE", {
      batchId: "b1",
      engagementId: ENG,
      branchName: "Andheri",
      overdueDays: 2,
    });
    expect(copy?.title).toBe("Branch Manager responses overdue: Andheri");
    expect(copy?.href).toBe(`/audit-execution/${ENG}`);
  });

  it.each(["WEEKLY_DIGEST", "BULK_DIGEST", "INVITATION"])(
    "%s is email-only and produces no bell row",
    (type) => {
      expect(notificationCopy(type, {})).toBeNull();
    },
  );

  it("annual plan events link to the audit plans page", () => {
    const copy = notificationCopy("annual_plan.submitted", {
      fiscalYear: "2026-27",
      version: 2,
    });
    expect(copy).toEqual({
      title: "Annual audit plan submitted for approval, 2026-27",
      body: "Version 2",
      href: "/audit-plans",
    });
  });

  it("unknown types get a neutral title and no link", () => {
    expect(notificationCopy("SOMETHING_NEW", {})).toEqual({
      title: "New notification",
    });
    expect(notificationCopy("SOMETHING_NEW", { title: "Hello" })).toEqual({
      title: "Hello",
    });
  });

  it("covers every NotificationType value", () => {
    for (const type of Object.values(NotificationType)) {
      const copy = notificationCopy(type, {});
      if (["WEEKLY_DIGEST", "BULK_DIGEST", "INVITATION"].includes(type)) {
        expect(copy).toBeNull();
      } else {
        expect(copy?.title, type).not.toBe("New notification");
      }
    }
  });

  it("never throws or builds a broken link from a missing or hostile payload", () => {
    for (const type of Object.values(NotificationType)) {
      expect(() => notificationCopy(type, null)).not.toThrow();
      expect(() => notificationCopy(type, undefined)).not.toThrow();
      const copy = notificationCopy(type, {
        observationId: "../../admin",
        requisitionId: { nested: true },
        engagementId: 12.5,
        dueDate: "not a date",
      });
      if (copy?.href) {
        expect(copy.href).not.toContain("undefined");
        expect(copy.href).not.toContain("..");
        expect(copy.href.startsWith("/")).toBe(true);
      }
    }
  });

  it("clips very long titles", () => {
    const copy = notificationCopy("OBSERVATION_ASSIGNED", {
      observationTitle: "x".repeat(500),
    });
    expect(copy!.title.length).toBeLessThanOrEqual(160);
  });
});
