/**
 * GET /api/exports/annual-plan — guard and shape.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import ExcelJS from "exceljs";

vi.mock("server-only", () => ({}));
vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/annual-plans", () => ({
  getAnnualPlanExport: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prismaForTenant: vi.fn(() => ({
    tenant: {
      findUnique: vi.fn().mockResolvedValue({ name: "Apex Co-op Bank" }),
    },
  })),
}));

import { GET } from "../route";
import { getRequiredSession } from "@/data-access/session";
import { getAnnualPlanExport } from "@/data-access/annual-plans";
import { fakeSession } from "@/test/factories";

const PLAN = "71717171-7171-4171-8171-717171717171";

function request(id: string | null) {
  const url = new URL("http://localhost:3000/api/exports/annual-plan");
  if (id !== null) url.searchParams.set("id", id);
  return new NextRequest(url);
}

describe("GET /api/exports/annual-plan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refuses a role without audit_plan:read", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["BRANCH_HEAD"] }) as never,
    );
    const res = await GET(request(PLAN));
    expect(res.status).toBe(403);
    expect(getAnnualPlanExport).not.toHaveBeenCalled();
  });

  it("rejects a malformed id", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["CAE"] }) as never,
    );
    expect((await GET(request("x"))).status).toBe(400);
    expect((await GET(request(null))).status).toBe(400);
  });

  it("returns 404 for a version outside the tenant", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["CAE"] }) as never,
    );
    vi.mocked(getAnnualPlanExport).mockResolvedValue(null);
    expect((await GET(request(PLAN))).status).toBe(404);
  });

  it("writes the snapshot rows to an xlsx named for the FY and version", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["CAE"] }) as never,
    );
    vi.mocked(getAnnualPlanExport).mockResolvedValue({
      fiscalYear: 2026,
      version: 2,
      status: "BOARD_APPROVED",
      boardResolutionRef: "ACB/2026/14",
      boardApprovedAt: new Date("2026-04-20T00:00:00Z"),
      fromSnapshot: true,
      rows: [
        {
          engagementId: "e1",
          branchCode: "BR002",
          branchName: "Kothrud Branch",
          quarter: "Q3_OCT_DEC",
          plannedStart: "2026-10-05",
          plannedEnd: null,
          ramScore: 3.75,
          ramRating: "VERY_HIGH",
          auditFrequency: 12,
        },
      ],
    });

    const res = await GET(request(PLAN));

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="annual-audit-plan-FY2026-27-v2.xlsx"',
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await res.arrayBuffer());
    const sheet = workbook.worksheets[0];
    expect(String(sheet.getCell("A2").value)).toContain(
      "Annual Audit Plan FY 2026-27 · v2 · ACB approved · Resolution ACB/2026/14",
    );
    expect(sheet.getRow(5).getCell(1).value).toBe("Quarter");
    const data = sheet.getRow(6);
    expect(data.getCell(1).value).toBe("Q3 (Oct-Dec)");
    expect(data.getCell(2).value).toBe("BR002");
    expect(data.getCell(4).value).toBe("05/10/2026");
    expect(data.getCell(6).value).toBe(3.75);
    expect(data.getCell(7).value).toBe("Very High");
  });
});
