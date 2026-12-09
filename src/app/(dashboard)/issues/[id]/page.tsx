import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getIssueDetail, getIssueOwnerCandidates } from "@/data-access/issues";
import { IssueDetailView } from "@/components/issues/issue-detail";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function IssueDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePermission("issue:read");
  await requireFeature(MODULE_FLAGS.issues);
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const tenantId = session.user.tenantId;
  const [issue, owners] = await Promise.all([
    getIssueDetail(tenantId, id),
    getIssueOwnerCandidates(tenantId),
  ]);
  if (!issue) notFound();

  return (
    <IssueDetailView
      issue={issue}
      owners={owners}
      currentUserId={session.user.id}
      canManage={hasPermission(session.user.roles, "issue:manage")}
      canAcceptRisk={hasPermission(session.user.roles, "issue:accept_risk")}
    />
  );
}
