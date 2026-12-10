import { NextRequest, NextResponse } from "next/server";
import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { getRequiredSession } from "@/data-access/session";
import {
  getEnabledFeatures,
  isFeatureEnabled,
} from "@/data-access/feature-flags";
import { buildAgendaPack } from "@/data-access/governance-agenda";
import { getBankName, getMeetingAgendaPack } from "@/data-access/governance";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { agendaPackWorkbook } from "@/lib/governance-agenda-xlsx";
import type { AgendaPack } from "@/lib/governance-agenda";
import { AgendaPackPdf } from "@/components/governance/agenda-pack-pdf";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/governance/agenda-pack?format=pdf|xlsx[&meetingId=<uuid>]
 *
 * Downloads the ACB agenda pack. With a meetingId whose meeting has a pack
 * attached, the attached snapshot is rendered (what the committee saw);
 * otherwise the pack is assembled from live data now. Read-only: needs
 * board:agenda and the governance module.
 */
export async function GET(request: NextRequest) {
  const session = await getRequiredSession();
  if (!hasPermission(session.user.roles, "board:agenda")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const tenantId = session.user.tenantId;
  if (!(await isFeatureEnabled(tenantId, MODULE_FLAGS.governance))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const format = request.nextUrl.searchParams.get("format") ?? "pdf";
  if (format !== "pdf" && format !== "xlsx") {
    return NextResponse.json({ error: "Unknown format" }, { status: 400 });
  }
  const meetingId = request.nextUrl.searchParams.get("meetingId");
  if (meetingId && !UUID.test(meetingId)) {
    return NextResponse.json({ error: "Invalid meeting" }, { status: 400 });
  }

  try {
    const snapshot = meetingId
      ? ((await getMeetingAgendaPack(
          session,
          meetingId,
        )) as unknown as AgendaPack | null)
      : null;
    const pack =
      snapshot ??
      (await buildAgendaPack(session, {
        generatedBy: session.user.name,
        enabledFeatures: await getEnabledFeatures(tenantId),
      }));
    const bankName = await getBankName(session);
    const stamp = pack.generatedAt.slice(0, 10);

    if (format === "xlsx") {
      const body = await agendaPackWorkbook(pack, bankName);
      return new NextResponse(body, {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="acb-agenda-pack-${stamp}.xlsx"`,
        },
      });
    }

    const pdf = await renderToBuffer(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- react-pdf Document typing
      React.createElement(AgendaPackPdf, { pack, bankName }) as any,
    );
    return new NextResponse(new Uint8Array(pdf) as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="acb-agenda-pack-${stamp}.pdf"`,
      },
    });
  } catch (error) {
    logger.error({ error, action: "agenda_pack_failed" }, "agenda pack failed");
    return NextResponse.json(
      { error: "Could not build the agenda pack" },
      { status: 500 },
    );
  }
}
