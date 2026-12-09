import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { getIssueOwnerCandidates } from "@/data-access/issues";
import { IssueForm } from "@/components/issues/issue-form";
import * as s from "@/components/issues/styles";

export default async function NewIssuePage() {
  const session = await requirePermission("issue:manage");
  await requireFeature(MODULE_FLAGS.issues);
  const owners = await getIssueOwnerCandidates(session.user.tenantId);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/issues" className={`${s.link} text-[13px]`}>
          Issues
        </Link>
        <h1 className={s.pageTitle}>Raise an issue</h1>
        <p className={s.meta}>
          For an issue from any source. To raise one from an internal-audit
          observation, open the observation and use Promote to issue.
        </p>
      </div>
      <IssueForm owners={owners} />
    </div>
  );
}
