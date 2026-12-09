import { describe, it, expect } from "vitest";
import { renderEmailTemplate } from "@/emails/render";

describe("requisition sent email", () => {
  it("names the branch and due date and links to the branch's requisition", async () => {
    const { subject, html, text } = await renderEmailTemplate(
      "requisition-sent",
      {
        bankName: "Pune Sahakari UCB",
        appUrl: "https://aegis.example",
        requisitionId: "61616161-6161-4161-8161-616161616161",
        engagementId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        branchName: "Kothrud Branch",
        dueDate: "15 Jan 2027",
        itemCount: 15,
        recipientName: "Asha Kulkarni",
      },
    );

    expect(subject).toBe(
      "[Pune Sahakari UCB] Pre-audit data requisition for Kothrud Branch — due 15 Jan 2027",
    );
    expect(html).toContain(
      "https://aegis.example/auditee/requisitions/61616161-6161-4161-8161-616161616161",
    );
    expect(html).toContain("Asha Kulkarni");
    expect(text).toContain("15 Jan 2027");
    expect(text).toContain("15");
  });
});
