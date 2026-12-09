import { describe, it, expect } from "vitest";
import {
  AddParaActionSchema,
  CreateRegulatoryObservationSchema,
  UpdateParaDetailsSchema,
} from "../schemas";

describe("regulatory hub schemas", () => {
  it("keeps calendar dates at UTC midnight and rejects a due date before receipt", () => {
    const ok = CreateRegulatoryObservationSchema.parse({
      source: "RBI_INSPECTION",
      referenceNo: "RBI/1",
      dateReceived: "2026-12-01",
      responseDueDate: "2026-12-31",
      severity: "HIGH",
      description: "A sufficiently long observation.",
    });
    expect(ok.dateReceived.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(ok.riskCategory).toBeNull();

    const bad = CreateRegulatoryObservationSchema.safeParse({
      source: "RBI_INSPECTION",
      referenceNo: "RBI/1",
      dateReceived: "2026-12-01",
      responseDueDate: "2026-11-01",
      severity: "HIGH",
      description: "A sufficiently long observation.",
    });
    expect(bad.success).toBe(false);
  });

  it("leaves the due date alone when an update omits it", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(
      UpdateParaDetailsSchema.parse({ id }).responseDueDate,
    ).toBeUndefined();
    expect(
      UpdateParaDetailsSchema.parse({ id, responseDueDate: "" })
        .responseDueDate,
    ).toBeNull();
  });

  it("needs an owner department or branch on a para action", () => {
    const base = {
      regulatoryObservationId: "00000000-0000-4000-8000-000000000001",
      description: "Obtain valuation reports",
    };
    expect(AddParaActionSchema.safeParse(base).success).toBe(false);
    expect(
      AddParaActionSchema.safeParse({ ...base, ownerDepartment: "CREDIT" })
        .success,
    ).toBe(true);
  });
});
