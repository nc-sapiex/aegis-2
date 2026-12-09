import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getIssueBoard, type IssueBoardFilters } from "@/data-access/issues";
import { IssueBoard } from "@/components/issues/issue-board";

function one(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v ? v : undefined;
}

export default async function IssuesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission("issue:read");
  await requireFeature(MODULE_FLAGS.issues);

  const params = await searchParams;
  const filters: IssueBoardFilters = {
    view: one(params.view),
    source: one(params.source),
    severity: one(params.severity),
    status: one(params.status),
  };
  const { rows, summary } = await getIssueBoard(session.user.tenantId, filters);

  return (
    <IssueBoard
      rows={rows}
      summary={summary}
      filters={filters}
      canManage={hasPermission(session.user.roles, "issue:manage")}
    />
  );
}
