import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { getPlanEntities } from "@/data-access/risk-register";
import { WhatIfView } from "@/components/risk-register/what-if-view";

export default async function RiskSimulationPage() {
  const session = await requirePermission("risk_register:read");
  await requireFeature(MODULE_FLAGS.riskRegister);

  const entities = await getPlanEntities(session.user.tenantId);

  return (
    <WhatIfView
      entities={entities.map((e) => ({
        id: e.id,
        name: e.name,
        baseScore: e.baseScore,
        risks: e.risks,
        riskLabels: e.riskLabels,
      }))}
    />
  );
}
