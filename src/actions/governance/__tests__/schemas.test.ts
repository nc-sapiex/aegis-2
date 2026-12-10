import { describe, expect, it } from "vitest";
import {
  PolicyVersionFieldsSchema,
  RecordReviewCompletionSchema,
  SaveCommitteeSchema,
  parseDay,
} from "../schemas";

const ID = "11111111-1111-4111-8111-111111111111";

describe("governance schemas", () => {
  it("normalises empty optional text to null", () => {
    const parsed = SaveCommitteeSchema.parse({
      name: " ACB ",
      committeeType: "ACB",
      description: "",
      quorum: 3,
      meetingFrequency: "QUARTERLY",
      minMeetingsPerYear: null,
    });
    expect(parsed).toMatchObject({
      name: "ACB",
      description: null,
      compositionRequirements: null,
      isActive: true,
    });
  });

  it("accepts only known review period keys", () => {
    const base = {
      reviewItemId: ID,
      completedAt: "2026-08-01",
      meetingId: null,
    };
    for (const periodKey of ["2026-Q2", "2026-H1", "2026-FY", "2026-07"]) {
      expect(
        RecordReviewCompletionSchema.safeParse({ ...base, periodKey }).success,
      ).toBe(true);
    }
    expect(
      RecordReviewCompletionSchema.safeParse({ ...base, periodKey: "Q2" })
        .success,
    ).toBe(false);
  });

  it("requires ISO dates on a policy version", () => {
    const ok = PolicyVersionFieldsSchema.safeParse({
      policyId: ID,
      version: "2.0",
      approvalDate: "2026-01-20",
      effectiveFrom: "2026-02-01",
    });
    expect(ok.success).toBe(true);
    const bad = PolicyVersionFieldsSchema.safeParse({
      policyId: ID,
      version: "2.0",
      approvalDate: "20/01/2026",
      effectiveFrom: "2026-02-01",
    });
    expect(bad.success).toBe(false);
  });

  it("parses a day as UTC midnight", () => {
    expect(parseDay("2026-02-01").toISOString()).toBe(
      "2026-02-01T00:00:00.000Z",
    );
  });
});
