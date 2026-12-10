import Link from "next/link";
import { requireAnyPermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listGovernanceUsers, listPolicies } from "@/data-access/governance";
import { policyReviewState } from "@/lib/governance-calendar-engine";
import { formatDay, humanize } from "@/lib/governance-agenda";
import { GovernancePageHeader } from "@/components/governance/page-header";
import { CreatePolicyForm } from "@/components/governance/policy-forms";
import { POLICY_TONE, StateWord } from "@/components/governance/state-word";
import { g } from "@/components/governance/styles";

export const dynamic = "force-dynamic";

/** Policy library and review tracker (SDD p68). */
export default async function PoliciesPage() {
  const session = await requireAnyPermission(["policy:read", "policy:manage"]);
  await requireFeature(MODULE_FLAGS.governance);
  const roles = session.user.roles;
  const canManage = hasPermission(roles, "policy:manage");
  const [policies, people] = await Promise.all([
    listPolicies(session),
    canManage ? listGovernanceUsers(session) : Promise.resolve([]),
  ]);
  const today = new Date();
  const states = policies.map((p) => policyReviewState(p.reviewDueDate, today));
  const overdue = states.filter((s) => s === "OVERDUE").length;
  const dueSoon = states.filter((s) => s === "DUE_SOON").length;

  return (
    <div className="space-y-8">
      <GovernancePageHeader
        roles={roles}
        title="Policy library"
        lede={`${policies.length} policies · ${overdue} overdue for review · ${dueSoon} due within 30 days.`}
      />

      {policies.length === 0 ? (
        <p className={g.meta}>No policies in the library yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={g.table}>
            <thead>
              <tr>
                <th scope="col" className={g.th}>
                  Policy
                </th>
                <th scope="col" className={g.th}>
                  Category
                </th>
                <th scope="col" className={g.th}>
                  Version
                </th>
                <th scope="col" className={g.th}>
                  Approved
                </th>
                <th scope="col" className={g.th}>
                  Last review
                </th>
                <th scope="col" className={g.th}>
                  Next review
                </th>
                <th scope="col" className={g.th}>
                  Owner
                </th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p, i) => {
                const tone = POLICY_TONE[states[i]];
                return (
                  <tr key={p.id}>
                    <td className={g.td}>
                      <Link
                        className={g.link}
                        href={`/governance/policies/${p.id}`}
                      >
                        {p.name}
                      </Link>
                      <span className="block">
                        <StateWord tone={tone.tone}>{tone.word}</StateWord>
                      </span>
                    </td>
                    <td className={g.td}>{humanize(p.category)}</td>
                    <td className={g.td}>
                      {p._count.versions > 0
                        ? p.version
                        : "No approved version"}
                    </td>
                    <td className={g.td}>{formatDay(p.approvalDate) || "—"}</td>
                    <td className={g.td}>
                      {formatDay(p.lastReviewDate) || "—"}
                    </td>
                    <td className={g.td}>
                      {formatDay(p.reviewDueDate) || "—"}
                    </td>
                    <td className={g.td}>{p.owner?.name ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canManage && (
        <section className="space-y-3" aria-labelledby="add-policy">
          <h2 id="add-policy" className={g.sectionTitle}>
            Add a policy
          </h2>
          <CreatePolicyForm
            people={people.map((u) => ({ id: u.id, name: u.name }))}
          />
        </section>
      )}
    </div>
  );
}
