import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { getControlTestResults } from "@/data-access/control-library";
import { computeControlEffectiveness } from "@/lib/control-effectiveness-engine";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { ControlsNav } from "@/components/control-library/controls-nav";
import { EffectivenessView } from "@/components/control-library/effectiveness-view";

interface PageProps {
  searchParams: Promise<{ period?: string }>;
}

export default async function ControlEffectivenessPage({
  searchParams,
}: PageProps) {
  const session = await requirePermission("control_library:read");
  await requireFeature(MODULE_FLAGS.controlLibrary);
  const { period } = await searchParams;
  const granularity = period === "month" ? "month" : "quarter";

  const results = await getControlTestResults(session.user.tenantId);
  const summary = computeControlEffectiveness(results, { granularity });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[27px]">Control effectiveness</h1>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          Pass rate is effective ÷ (effective + ineffective). Tests concluded
          “not tested” are counted but left out of the rate.
        </p>
      </div>
      <ControlsNav current="effectiveness" />
      <EffectivenessView summary={summary} granularity={granularity} />
    </div>
  );
}
