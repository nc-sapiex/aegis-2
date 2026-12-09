import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  getRiskPlanInputs,
  listEntityOptions,
  listRiskOwnerOptions,
  listRisks,
} from "@/data-access/risk-register";
import { RiskRegisterView } from "@/components/risk-register/risk-register-view";

export default async function RiskRegisterPage() {
  const session = await requirePermission("risk_register:read");
  await requireFeature(MODULE_FLAGS.riskRegister);
  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "risk_register:manage");

  const [risks, planInputs, entities, owners] = await Promise.all([
    listRisks(tenantId),
    getRiskPlanInputs(tenantId),
    canManage ? listEntityOptions(tenantId) : Promise.resolve([]),
    canManage ? listRiskOwnerOptions(tenantId) : Promise.resolve([]),
  ]);

  return (
    <RiskRegisterView
      risks={risks}
      planInputs={planInputs}
      entities={entities}
      owners={owners}
      canManage={canManage}
    />
  );
}
