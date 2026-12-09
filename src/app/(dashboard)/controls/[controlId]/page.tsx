import { notFound } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getControlDetail,
  getControlFormOptions,
  getControlTestHistory,
} from "@/data-access/control-library";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import {
  CONTROL_FREQUENCIES,
  CONTROL_TYPES,
  type ControlFrequency,
  type ControlType,
} from "@/lib/work-program-engine";
import { ChevronLeft } from "@/lib/icons";
import { ControlDetail } from "@/components/control-library/control-detail";

interface PageProps {
  params: Promise<{ controlId: string }>;
}

export default async function ControlDetailPage({ params }: PageProps) {
  const session = await requirePermission("control_library:read");
  await requireFeature(MODULE_FLAGS.controlLibrary);
  const { controlId } = await params;
  if (!z.string().uuid().safeParse(controlId).success) notFound();

  const tenantId = session.user.tenantId;
  const [control, history, options] = await Promise.all([
    getControlDetail(tenantId, controlId),
    getControlTestHistory(tenantId, controlId),
    getControlFormOptions(tenantId),
  ]);
  if (!control) notFound();

  const controlType = (CONTROL_TYPES as readonly string[]).includes(
    control.controlType,
  )
    ? (control.controlType as ControlType)
    : "PREVENTIVE";
  const frequency = (CONTROL_FREQUENCIES as readonly string[]).includes(
    control.frequency,
  )
    ? (control.frequency as ControlFrequency)
    : "DAILY";

  return (
    <div className="space-y-4">
      <Link
        href="/controls"
        className="inline-flex items-center gap-1 text-[13px] text-[color:hsl(var(--muted-foreground))] hover:text-[color:hsl(var(--foreground))]"
      >
        <ChevronLeft className="h-4 w-4" />
        Control library
      </Link>
      <ControlDetail
        control={{
          form: {
            controlId: control.id,
            controlCode: control.controlCode,
            processArea: control.processArea,
            controlObjective: control.controlObjective ?? "",
            description: control.description,
            controlType,
            frequency,
            owner: control.owner ?? "",
            isKeyControl: control.isKeyControl,
            riskRegisterId: control.riskRegisterId ?? "",
            auditAreaId: control.auditAreaId ?? "",
            branchTypes: control.branchTypes,
          },
          isActive: control.isActive,
          riskStatement: control.riskRegister?.riskStatement ?? null,
          auditAreaName:
            options.auditAreas.find((a) => a.id === control.auditAreaId)
              ?.label ?? null,
          procedures: control.testProcedures.map((p) => ({
            id: p.id,
            procedureCode: p.procedureCode,
            name: p.name,
            testType: p.testType,
            description: p.description,
            sampleMethodology: p.sampleMethodology,
            sampleSize: p.sampleSize,
            sampleGuidance: p.sampleGuidance,
            expectedEvidence: p.expectedEvidence,
            passCriteria: p.passCriteria,
            isActive: p.isActive,
          })),
        }}
        history={history}
        options={options}
        canManage={hasPermission(session.user.roles, "control_library:manage")}
      />
    </div>
  );
}
