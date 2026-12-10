import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prismaSystem: { tenant: { findMany: vi.fn() } },
}));
vi.mock("@/data-access/audited-mutation", () => ({
  systemActor: (tenantId: string) => ({ kind: "system", tenantId }),
}));
vi.mock("@/data-access/continuous-auditing-runner", () => ({
  executeCaRuleRun: vi.fn(),
}));

import { prismaSystem } from "@/lib/prisma";
import { executeCaRuleRun } from "@/data-access/continuous-auditing-runner";
import { processCaRuleRuns } from "../ca-rule-run";

const on = { features: ["continuous_auditing"] };

describe("processCaRuleRuns", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.LICENSE_FILE_PATH;
  });

  it("runs only tenants with the flag on, as the system actor", async () => {
    vi.mocked(prismaSystem.tenant.findMany).mockResolvedValue([
      { id: "t-on", shortName: "On", settings: on },
      { id: "t-off", shortName: "Off", settings: { features: ["irac"] } },
      { id: "t-none", shortName: "None", settings: null },
    ] as never);
    vi.mocked(executeCaRuleRun).mockResolvedValue({
      runId: "r",
      rulesEvaluated: 1,
      matches: 0,
      exceptionsCreated: 0,
      newHighOrCritical: 0,
    });

    await processCaRuleRuns();

    expect(executeCaRuleRun).toHaveBeenCalledTimes(1);
    expect(executeCaRuleRun).toHaveBeenCalledWith(
      { kind: "system", tenantId: "t-on" },
      "SCHEDULED",
    );
  });

  it("keeps going when one tenant's run fails", async () => {
    vi.mocked(prismaSystem.tenant.findMany).mockResolvedValue([
      { id: "t1", shortName: "One", settings: on },
      { id: "t2", shortName: "Two", settings: on },
    ] as never);
    vi.mocked(executeCaRuleRun)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({
        runId: "r",
        rulesEvaluated: 0,
        matches: 0,
        exceptionsCreated: 0,
        newHighOrCritical: 0,
      });

    await expect(processCaRuleRuns()).resolves.toBeUndefined();
    expect(executeCaRuleRun).toHaveBeenCalledTimes(2);
  });
});
