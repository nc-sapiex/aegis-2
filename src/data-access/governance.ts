import "server-only";
import { prismaForTenant } from "./prisma";
import type { AuthSession as Session } from "@/lib/auth";

/**
 * M20 governance reads: committee registry, meetings, Board review calendar
 * and policy library (SDD pp. 67–68).
 *
 * DAL 5-step pattern: session → prismaForTenant → explicit where tenantId →
 * step-4 runtime assertion on returned rows → typed data. Writes live in
 * src/actions/governance/ under withAuditedMutation.
 */

function assertTenant(
  rows: ReadonlyArray<{ tenantId: string }>,
  tenantId: string,
  where: string,
): void {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      console.error(`CRITICAL: Tenant ID mismatch in ${where}`, {
        expected: tenantId,
        received: row.tenantId,
      });
      throw new Error("Data isolation violation detected");
    }
  }
}

const userName = { select: { id: true, name: true } } as const;

// ─── Committees ─────────────────────────────────────────────────────────────

export async function listCommittees(session: Session) {
  const tenantId = session.user.tenantId;
  const rows = await prismaForTenant(tenantId).committee.findMany({
    where: { tenantId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: {
      members: {
        orderBy: { createdAt: "asc" },
        include: { user: userName },
      },
      meetings: {
        where: { tenantId },
        orderBy: { meetingDate: "desc" },
        select: { id: true, meetingDate: true, status: true },
      },
    },
  });
  assertTenant(rows, tenantId, "listCommittees");
  return rows;
}

export type CommitteeListRow = Awaited<
  ReturnType<typeof listCommittees>
>[number];

export async function getCommittee(session: Session, committeeId: string) {
  const tenantId = session.user.tenantId;
  const row = await prismaForTenant(tenantId).committee.findFirst({
    where: { id: committeeId, tenantId },
    include: {
      members: {
        orderBy: { createdAt: "asc" },
        include: { user: userName },
      },
      meetings: {
        where: { tenantId },
        orderBy: { meetingDate: "desc" },
        include: {
          _count: { select: { decisions: true, actionItems: true } },
        },
      },
    },
  });
  if (row) assertTenant([row, ...row.meetings], tenantId, "getCommittee");
  return row;
}

// ─── Meetings ───────────────────────────────────────────────────────────────

export async function getMeeting(session: Session, meetingId: string) {
  const tenantId = session.user.tenantId;
  const row = await prismaForTenant(tenantId).committeeMeeting.findFirst({
    where: { id: meetingId, tenantId },
    include: {
      committee: {
        include: {
          members: { include: { user: userName } },
        },
      },
      decisions: { where: { tenantId }, orderBy: { sequence: "asc" } },
      actionItems: {
        where: { tenantId },
        orderBy: [{ status: "asc" }, { dueDate: "asc" }],
        include: { owner: userName },
      },
      reviewCompletions: {
        where: { tenantId },
        include: { reviewItem: { select: { title: true } } },
      },
    },
  });
  if (row) {
    assertTenant(
      [row, row.committee, ...row.decisions, ...row.actionItems],
      tenantId,
      "getMeeting",
    );
  }
  return row;
}

export type MeetingDetail = NonNullable<Awaited<ReturnType<typeof getMeeting>>>;

/** Scheduled meetings from `from` onwards, soonest first. */
export async function listUpcomingMeetings(
  session: Session,
  from: Date,
  take = 10,
) {
  const tenantId = session.user.tenantId;
  const rows = await prismaForTenant(tenantId).committeeMeeting.findMany({
    where: { tenantId, status: "SCHEDULED", meetingDate: { gte: from } },
    orderBy: { meetingDate: "asc" },
    take,
    include: { committee: { select: { id: true, name: true } } },
  });
  assertTenant(rows, tenantId, "listUpcomingMeetings");
  return rows;
}

export async function listOpenActionItems(session: Session) {
  const tenantId = session.user.tenantId;
  const rows = await prismaForTenant(tenantId).committeeActionItem.findMany({
    where: { tenantId, status: "OPEN" },
    orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    include: {
      owner: userName,
      meeting: {
        select: {
          id: true,
          meetingDate: true,
          committee: { select: { name: true } },
        },
      },
    },
  });
  assertTenant(rows, tenantId, "listOpenActionItems");
  return rows;
}

// ─── Board review calendar ──────────────────────────────────────────────────

export async function getBoardCalendarData(session: Session) {
  const tenantId = session.user.tenantId;
  const db = prismaForTenant(tenantId);
  const [items, completions] = await Promise.all([
    db.boardReviewItem.findMany({
      where: { tenantId },
      orderBy: [{ isActive: "desc" }, { title: "asc" }],
      include: { committee: { select: { id: true, name: true } } },
    }),
    db.boardReviewCompletion.findMany({
      where: { tenantId },
      orderBy: { completedAt: "desc" },
      include: {
        meeting: {
          select: {
            id: true,
            meetingDate: true,
            committee: { select: { name: true } },
          },
        },
      },
    }),
  ]);
  assertTenant([...items, ...completions], tenantId, "getBoardCalendarData");
  return { items, completions };
}

// ─── Policies ───────────────────────────────────────────────────────────────

export async function listPolicies(session: Session) {
  const tenantId = session.user.tenantId;
  const rows = await prismaForTenant(tenantId).policyDocument.findMany({
    where: { tenantId, status: { not: "SUPERSEDED" } },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    include: {
      owner: userName,
      _count: { select: { versions: true } },
    },
  });
  assertTenant(rows, tenantId, "listPolicies");
  return rows;
}

export type PolicyListRow = Awaited<ReturnType<typeof listPolicies>>[number];

export async function getPolicy(session: Session, policyId: string) {
  const tenantId = session.user.tenantId;
  const row = await prismaForTenant(tenantId).policyDocument.findFirst({
    where: { id: policyId, tenantId },
    include: {
      owner: userName,
      versions: {
        where: { tenantId },
        orderBy: { effectiveFrom: "desc" },
      },
    },
  });
  if (row) assertTenant([row, ...row.versions], tenantId, "getPolicy");
  return row;
}

// ─── People ─────────────────────────────────────────────────────────────────

/** Active users of the tenant, for member and owner pickers. */
export async function listGovernanceUsers(session: Session) {
  const tenantId = session.user.tenantId;
  const rows = await prismaForTenant(tenantId).user.findMany({
    where: { tenantId, status: "ACTIVE" },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true, roles: true, tenantId: true },
  });
  for (const r of rows) {
    if (r.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
  return rows.map(({ tenantId: _t, ...rest }) => rest);
}

/** The bank's name for pack headers. */
export async function getBankName(session: Session): Promise<string> {
  const tenantId = session.user.tenantId;
  const tenant = await prismaForTenant(tenantId).tenant.findFirst({
    where: { id: tenantId },
    select: { id: true, name: true },
  });
  if (tenant && tenant.id !== tenantId) {
    throw new Error("Data isolation violation detected");
  }
  return tenant?.name ?? "AEGIS";
}

/** The agenda pack snapshot attached to a meeting, if any. */
export async function getMeetingAgendaPack(
  session: Session,
  meetingId: string,
) {
  const tenantId = session.user.tenantId;
  const row = await prismaForTenant(tenantId).committeeMeeting.findFirst({
    where: { id: meetingId, tenantId },
    select: { tenantId: true, agendaPack: true },
  });
  if (row) assertTenant([row], tenantId, "getMeetingAgendaPack");
  return row?.agendaPack ?? null;
}
