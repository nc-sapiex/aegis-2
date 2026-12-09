import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import {
  getRiskDetail,
  listEngagementOptions,
  listRiskOwnerOptions,
} from "@/data-access/risk-register";
import { RiskDetailView } from "@/components/risk-register/risk-detail-view";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PageProps {
  params: Promise<{ riskId: string }>;
}

export default async function RiskDetailPage({ params }: PageProps) {
  const { riskId } = await params;
  const session = await requirePermission("risk_register:read");
  await requireFeature(MODULE_FLAGS.riskRegister);
  if (!UUID.test(riskId)) notFound();

  const tenantId = session.user.tenantId;
  const canManage = hasPermission(session.user.roles, "risk_register:manage");

  const [risk, owners, engagements] = await Promise.all([
    getRiskDetail(tenantId, riskId),
    canManage ? listRiskOwnerOptions(tenantId) : Promise.resolve([]),
    canManage ? listEngagementOptions(tenantId) : Promise.resolve([]),
  ]);
  if (!risk) notFound();

  return (
    <RiskDetailView
      risk={risk}
      owners={owners}
      engagements={engagements}
      canManage={canManage}
    />
  );
}
