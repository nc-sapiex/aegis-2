import Link from "next/link";
import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { cn } from "@/lib/utils";
import { RegulatoryEntryForm } from "@/components/regulatory/regulatory-entry-form";
import { linkClass, muted } from "@/components/regulatory/ui";

export default async function NewRegulatoryParasPage() {
  await requirePermission("regulatory:manage");
  await requireFeature(MODULE_FLAGS.regulatoryHub);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-[13px]">
          <Link href="/regulatory" className={linkClass}>
            Regulatory observations
          </Link>
        </p>
        <h1 className="text-[27px]">Record paras</h1>
        <p className={cn("text-[13px]", muted)}>
          Enter one observation, or paste every para of an inspection or audit
          report at once.
        </p>
      </div>
      <RegulatoryEntryForm today={new Date().toISOString().slice(0, 10)} />
    </div>
  );
}
