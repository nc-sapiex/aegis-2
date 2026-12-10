import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { listTemplates } from "@/data-access/concurrent-audit";
import { ConcurrentAuditNav } from "@/components/concurrent-audit/module-nav";
import { TemplateEditor } from "@/components/concurrent-audit/template-editor";

/**
 * Scope templates (SDD M15, p.60): the RBI-aligned seed (cash, treasury,
 * advances, deposits/KYC, off-balance sheet, revenue leakage, housekeeping,
 * EDP) and the bank's own edits.
 */
export default async function ConcurrentTemplatesPage() {
  const session = await requirePermission("concurrent_audit:manage");
  await requireFeature(MODULE_FLAGS.concurrentAudit);
  const templates = await listTemplates(session);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-[27px]">Concurrent audit scope templates</h1>
        <p className="text-[13px] text-[color:var(--muted-foreground)]">
          Checkpoints the concurrent auditor marks each period. A change applies
          to periods recorded after it; recorded entries keep the checkpoint
          text they were marked against.
        </p>
        <ConcurrentAuditNav current="/concurrent-audit/templates" canManage />
      </div>
      <TemplateEditor templates={templates} />
    </div>
  );
}
