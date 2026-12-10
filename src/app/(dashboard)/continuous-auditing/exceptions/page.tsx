import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  listCaAssignees,
  listCaRules,
  listDataExceptions,
  listEscalationTargets,
  type DataExceptionFilters,
} from "@/data-access/continuous-auditing";
import { DATA_EXCEPTION_STATUSES } from "@/lib/ca-exception-workflow";
import { CaSubnav } from "@/components/continuous-auditing/ca-ui";
import { MUTED } from "@/components/continuous-auditing/ca-styles";
import { ExceptionRegister } from "@/components/continuous-auditing/exception-register";

const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
const UUID = /^[0-9a-f-]{36}$/i;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function DataExceptionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission("ca:read");
  await requireFeature(MODULE_FLAGS.continuousAuditing);
  const tenantId = session.user.tenantId;
  const sp = await searchParams;

  const status = one(sp.status);
  const severity = one(sp.severity);
  const ruleId = one(sp.rule);
  const branchCode = one(sp.branch);
  const assigneeId = one(sp.assignee);
  const filters: DataExceptionFilters = {
    status: DATA_EXCEPTION_STATUSES.find((s) => s === status),
    severity: SEVERITIES.find((s) => s === severity),
    ruleId: ruleId && UUID.test(ruleId) ? ruleId : undefined,
    branchCode: branchCode?.slice(0, 40) || undefined,
    assigneeId: assigneeId && UUID.test(assigneeId) ? assigneeId : undefined,
  };

  const canTriage = hasPermission(session.user.roles, "ca:triage");
  const canEscalate =
    canTriage && hasPermission(session.user.roles, "observation:create");

  const [{ rows, total }, rules, assignees, targets] = await Promise.all([
    listDataExceptions(tenantId, filters),
    listCaRules(tenantId),
    listCaAssignees(tenantId),
    canEscalate
      ? listEscalationTargets(tenantId)
      : Promise.resolve({ modules: [], engagements: [] }),
  ]);
  const branchCodes = [
    ...new Set(rows.map((r) => r.branchCode).filter((b): b is string => !!b)),
  ].sort();
  if (filters.branchCode && !branchCodes.includes(filters.branchCode)) {
    branchCodes.push(filters.branchCode);
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[27px]">Continuous auditing</h1>
        <p className={`text-[13px] ${MUTED}`}>
          Data exceptions found by the rules. Review, explain, close, or
          escalate to an observation.
        </p>
      </header>
      <CaSubnav />
      <ExceptionRegister
        rows={rows}
        total={total}
        filters={{
          status: filters.status,
          severity: filters.severity,
          ruleId: filters.ruleId,
          branchCode: filters.branchCode,
          assigneeId: filters.assigneeId,
        }}
        rules={rules.map((r) => ({ id: r.id, code: r.code, name: r.name }))}
        branchCodes={branchCodes}
        assignees={assignees}
        targets={targets}
        canTriage={canTriage}
        canEscalate={canEscalate}
      />
    </div>
  );
}
