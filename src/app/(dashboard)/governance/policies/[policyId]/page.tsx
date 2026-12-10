import { notFound } from "next/navigation";
import { requireAnyPermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { getPolicy, listGovernanceUsers } from "@/data-access/governance";
import {
  nextVersionLabel,
  policyReviewState,
} from "@/lib/governance-calendar-engine";
import { formatDay, humanize } from "@/lib/governance-agenda";
import { POLICY_CATEGORIES } from "@/actions/governance/schemas";
import { GovernancePageHeader } from "@/components/governance/page-header";
import {
  PolicyDetailsForm,
  PolicyReviewForm,
  PolicyVersionForm,
  VersionLookup,
} from "@/components/governance/policy-forms";
import { POLICY_TONE, StateWord } from "@/components/governance/state-word";
import { g } from "@/components/governance/styles";

export const dynamic = "force-dynamic";

/** One policy: current version, review status, version history. */
export default async function PolicyPage({
  params,
}: {
  params: Promise<{ policyId: string }>;
}) {
  const session = await requireAnyPermission(["policy:read", "policy:manage"]);
  await requireFeature(MODULE_FLAGS.governance);
  const { policyId } = await params;
  const policy = await getPolicy(session, policyId);
  if (!policy) notFound();
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "policy:manage");
  const people = canManage
    ? (await listGovernanceUsers(session)).map((u) => ({
        id: u.id,
        name: u.name,
      }))
    : [];
  const state = policyReviewState(policy.reviewDueDate, new Date());
  const tone = POLICY_TONE[state];
  const hasVersions = policy.versions.length > 0;

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title={policy.name}
        lede={`${humanize(policy.category)} · ${
          hasVersions ? `version ${policy.version}` : "no approved version"
        } · owner ${policy.owner?.name ?? "not assigned"} · reviewed every ${policy.reviewFrequencyMonths} months`}
      />

      <dl className="grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-4">
        <div>
          <dt className={g.muted}>Review status</dt>
          <dd>
            <StateWord tone={tone.tone}>{tone.word}</StateWord>
          </dd>
        </div>
        <div>
          <dt className={g.muted}>Last approved</dt>
          <dd>{formatDay(policy.approvalDate) || "—"}</dd>
        </div>
        <div>
          <dt className={g.muted}>Last reviewed</dt>
          <dd>{formatDay(policy.lastReviewDate) || "—"}</dd>
        </div>
        <div>
          <dt className={g.muted}>Next review due</dt>
          <dd>{formatDay(policy.reviewDueDate) || "—"}</dd>
        </div>
        {policy.boardMinutesRef && (
          <div className="sm:col-span-4">
            <dt className={g.muted}>Board / ACB minutes</dt>
            <dd>{policy.boardMinutesRef}</dd>
          </div>
        )}
        {policy.summary && (
          <div className="sm:col-span-4">
            <dt className={g.muted}>Summary</dt>
            <dd className="text-[16px]">{policy.summary}</dd>
          </div>
        )}
      </dl>

      <section className="space-y-3" aria-labelledby="versions">
        <h2 id="versions" className={g.sectionTitle}>
          Version history
        </h2>
        {!hasVersions ? (
          <p className={g.meta}>No approved version recorded yet.</p>
        ) : (
          <>
            <table className={g.table}>
              <thead>
                <tr>
                  <th scope="col" className={g.th}>
                    Version
                  </th>
                  <th scope="col" className={g.th}>
                    Approved
                  </th>
                  <th scope="col" className={g.th}>
                    In force
                  </th>
                  <th scope="col" className={g.th}>
                    Minutes
                  </th>
                  <th scope="col" className={g.th}>
                    What changed
                  </th>
                  <th scope="col" className={g.th}>
                    Document
                  </th>
                </tr>
              </thead>
              <tbody>
                {policy.versions.map((v) => (
                  <tr key={v.id}>
                    <td className={g.td}>{v.version}</td>
                    <td className={g.td}>{formatDay(v.approvalDate)}</td>
                    <td className={g.td}>
                      {formatDay(v.effectiveFrom)} –{" "}
                      {v.effectiveTo ? formatDay(v.effectiveTo) : "now"}
                    </td>
                    <td className={g.td}>{v.boardMinutesRef ?? "—"}</td>
                    <td className={g.td}>{v.changeSummary ?? "—"}</td>
                    <td className={g.td}>
                      {v.fileRef ? (
                        <a
                          className={g.link}
                          href={`/api/download?key=${encodeURIComponent(v.fileRef)}`}
                        >
                          {v.fileName ?? "Download"}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <VersionLookup
              versions={policy.versions.map((v) => ({
                version: v.version,
                effectiveFrom: v.effectiveFrom.toISOString(),
                effectiveTo: v.effectiveTo ? v.effectiveTo.toISOString() : null,
              }))}
            />
          </>
        )}
      </section>

      {canManage && (
        <>
          <section className="space-y-3" aria-labelledby="new-version">
            <h2 id="new-version" className={g.sectionTitle}>
              Upload a new approved version
            </h2>
            <PolicyVersionForm
              policyId={policy.id}
              suggestedVersion={nextVersionLabel(
                hasVersions ? policy.version : null,
              )}
            />
          </section>
          {hasVersions && (
            <section className="space-y-3" aria-labelledby="review">
              <h2 id="review" className={g.sectionTitle}>
                Record a review without changes
              </h2>
              <PolicyReviewForm policyId={policy.id} />
            </section>
          )}
          <section className="space-y-3" aria-labelledby="details">
            <h2 id="details" className={g.sectionTitle}>
              Details
            </h2>
            <PolicyDetailsForm
              policyId={policy.id}
              people={people}
              initial={{
                ownerId: policy.ownerId,
                category: (POLICY_CATEGORIES as readonly string[]).includes(
                  policy.category,
                )
                  ? (policy.category as (typeof POLICY_CATEGORIES)[number])
                  : "OPERATIONS",
                reviewFrequencyMonths: policy.reviewFrequencyMonths,
                reviewDueDate: policy.reviewDueDate
                  ? policy.reviewDueDate.toISOString().slice(0, 10)
                  : null,
                summary: policy.summary ?? "",
              }}
            />
          </section>
        </>
      )}
    </div>
  );
}
