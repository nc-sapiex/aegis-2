import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";

vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/feature-flags", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("@/data-access/quality", () => ({
  getQaCycleDetail: vi.fn(),
  loadIaKpiInputs: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prismaForTenant: vi.fn() }));

import { GET } from "../route";
import { getRequiredSession } from "@/data-access/session";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { getQaCycleDetail, loadIaKpiInputs } from "@/data-access/quality";
import { prismaForTenant } from "@/lib/prisma";
import { summariseCycle } from "@/lib/qa-assessment-engine";
import { fakeSession, TENANT_A } from "@/test/factories";

const CYCLE = "51515151-5151-4151-8151-515151515151";
const call = (id = CYCLE) =>
  GET(new Request(`http://localhost/api/exports/quality/${id}`), {
    params: Promise.resolve({ cycleId: id }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRequiredSession).mockResolvedValue(
    fakeSession({ roles: ["CAE"] }) as never,
  );
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(prismaForTenant).mockReturnValue({
    tenant: { findFirst: vi.fn().mockResolvedValue({ name: "Test Bank" }) },
  } as never);
  vi.mocked(loadIaKpiInputs).mockResolvedValue({
    period: {
      from: new Date(Date.UTC(2025, 3, 1)),
      to: new Date(Date.UTC(2026, 2, 31)),
    },
    asOf: new Date(Date.UTC(2025, 9, 1)),
    engagements: [],
    complianceItems: [],
    observations: [],
    auditorCount: 0,
    assignments: [],
  });
});

describe("GET /api/exports/quality/[cycleId]", () => {
  it("answers 403 without qa_assessment:read", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["BRANCH_HEAD"] }) as never,
    );
    expect((await call()).status).toBe(403);
    expect(getQaCycleDetail).not.toHaveBeenCalled();
  });

  it("answers 404 when the module is off or the cycle is missing", async () => {
    vi.mocked(isFeatureEnabled).mockResolvedValueOnce(false);
    expect((await call()).status).toBe(404);
    expect(isFeatureEnabled).toHaveBeenCalledWith(TENANT_A, "quality");

    expect((await call("not-a-uuid")).status).toBe(404);

    vi.mocked(getQaCycleDetail).mockResolvedValueOnce(null);
    expect((await call()).status).toBe(404);
  });

  it("returns an xlsx pack with four sheets", async () => {
    const criteria = [
      {
        id: "a",
        criterionCode: "IIA-III.4",
        groupCode: "IIA-III",
        groupTitle: "Governing the internal audit function",
        text: "External quality assessment every five years.",
        rating: "DOES_NOT_CONFORM" as const,
        evidence: "ACB minutes",
        remarks: "None since 2019",
        ratedByName: "Test User",
        ratedAt: new Date(Date.UTC(2025, 8, 1)),
      },
    ];
    vi.mocked(getQaCycleDetail).mockResolvedValue({
      id: CYCLE,
      kind: "INTERNAL_ANNUAL",
      fiscalYear: 2025,
      title: "Annual internal self-assessment FY 2025-26",
      frameworkVersion: "2026.1",
      status: "COMPLETED",
      externalAssessor: null,
      overallRating: "DOES_NOT_CONFORM",
      summaryText: null,
      completedAt: new Date(Date.UTC(2025, 8, 2)),
      completedByName: "Test User",
      criteria,
      summary: summariseCycle([
        { groupCode: "IIA-III", rating: "DOES_NOT_CONFORM" },
      ]),
      gaps: [],
      actions: [
        {
          id: "x",
          cycleId: CYCLE,
          cycleTitle: "Annual internal self-assessment FY 2025-26",
          assessmentId: "a",
          criterionCode: "IIA-III.4",
          title: "Commission an EQA",
          description: null,
          ownerId: "o",
          ownerName: "Owner",
          targetDate: new Date(Date.UTC(2026, 2, 31)),
          status: "OPEN",
          completedAt: null,
          closureNote: null,
        },
      ],
    });

    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain(
      "qa-pack-fy2025-internal_annual.xlsx",
    );

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await res.arrayBuffer());
    expect(workbook.worksheets.map((s) => s.name)).toEqual([
      "Summary",
      "Criteria",
      "Gaps and actions",
      "IA KPIs",
    ]);
    expect(workbook.getWorksheet("Criteria")!.getRow(2).getCell(1).value).toBe(
      "IIA-III.4",
    );
    expect(workbook.getWorksheet("IA KPIs")!.rowCount).toBe(8);
  });
});
