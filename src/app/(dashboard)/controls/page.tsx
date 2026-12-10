import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import {
  getControlFormOptions,
  listControls,
} from "@/data-access/control-library";
import { hasPermission } from "@/lib/permissions";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { ControlRegister } from "@/components/control-library/control-register";
import { ControlsNav } from "@/components/control-library/controls-nav";

export default async function ControlLibraryPage() {
  const session = await requirePermission("control_library:read");
  await requireFeature(MODULE_FLAGS.controlLibrary);
  const tenantId = session.user.tenantId;

  const [controls, options] = await Promise.all([
    listControls(tenantId, { includeInactive: true }),
    getControlFormOptions(tenantId),
  ]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[27px]">Control library</h1>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          The bank&apos;s controls, how each is tested, and the work programs
          built from them.
        </p>
      </div>
      <ControlsNav current="library" />
      <ControlRegister
        controls={controls}
        options={options}
        canManage={hasPermission(session.user.roles, "control_library:manage")}
      />
    </div>
  );
}
