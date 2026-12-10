import { requirePermission } from "@/lib/guards";
import { requireFeature } from "@/data-access/feature-flags";
import { MODULE_FLAGS } from "@/lib/module-flags";
import { hasPermission } from "@/lib/permissions";
import { listCaRules } from "@/data-access/continuous-auditing";
import { CA_RULE_PACKS } from "@/lib/ca-rule-packs";
import { CA_DOMAINS, CA_DOMAIN_SCHEMAS } from "@/lib/ca-data-schemas";
import { CaSubnav } from "@/components/continuous-auditing/ca-ui";
import { RuleManager } from "@/components/continuous-auditing/rule-manager";

export default async function ContinuousAuditingRulesPage() {
  const session = await requirePermission("ca:read");
  await requireFeature(MODULE_FLAGS.continuousAuditing);
  const rules = await listCaRules(session.user.tenantId);
  const codes = new Set(rules.map((r) => r.code));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[27px]">Continuous auditing</h1>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          Rules that test every row of each uploaded dataset.
        </p>
      </header>
      <CaSubnav />
      <RuleManager
        rules={rules}
        packs={CA_RULE_PACKS.map((p) => ({
          code: p.code,
          name: p.name,
          ruleCount: p.rules.length,
          installedCount: p.rules.filter((r) => codes.has(r.code)).length,
        }))}
        domains={CA_DOMAINS.map((d) => ({
          value: d,
          label: CA_DOMAIN_SCHEMAS[d].label,
        }))}
        canManage={hasPermission(session.user.roles, "ca:manage")}
      />
    </div>
  );
}
