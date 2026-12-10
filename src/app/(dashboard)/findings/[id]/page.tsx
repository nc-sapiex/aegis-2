import { getObservationById } from "@/data-access/observations";
import { FindingDetail } from "@/components/findings/finding-detail";
import { requirePermission } from "@/lib/guards";
import { notFound } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { isFeatureEnabled } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { getIssueForObservation } from "@/data-access/issues";
import { PromoteToIssue } from "@/components/issues/promote-to-issue";

interface FindingPageProps {
  params: Promise<{ id: string }>;
}

export default async function FindingPage({ params }: FindingPageProps) {
  const { id } = await params;
  const session = await requirePermission("observation:read");
  const observation = await getObservationById(session, id);

  if (!observation) {
    notFound();
  }

  // M12: link to, or promote into, the issue register when the module is on.
  const tenantId = session.user.tenantId;
  const showIssues =
    hasPermission(session.user.roles, "issue:read") &&
    (await isFeatureEnabled(tenantId, MODULE_FLAGS.issues));
  const issuePanel = showIssues ? (
    <PromoteToIssue
      observationId={observation.id}
      linkedIssue={await getIssueForObservation(tenantId, observation.id)}
      canPromote={hasPermission(session.user.roles, "issue:manage")}
    />
  ) : null;

  return (
    <FindingDetail
      observation={observation}
      session={session}
      issuePanel={issuePanel}
    />
  );
}
