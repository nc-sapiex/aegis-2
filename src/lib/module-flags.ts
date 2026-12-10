/**
 * Feature-flag keys for the non-core SDD modules (M8–M20).
 *
 * A module is on for a tenant when its key is in the set returned by
 * getFeatureFlags (license features on-prem, tenant.settings.features in
 * SaaS). "core" is always on. Pages guard with requireFeature(); server
 * actions check isFeatureEnabled() before any write.
 */
export const MODULE_FLAGS = {
  riskRegister: "risk_register", // M8 risk register + M14 audit universe
  controlLibrary: "control_library", // M9 control library + work programs
  issues: "issues", // M12 issue & action management
  quality: "quality", // M13 quality management
  concurrentAudit: "concurrent_audit", // M15
  irac: "irac", // M16 IRAC & provisioning engine
  treasury: "treasury", // M17 investment & treasury + inter-bank exposure
  isAudit: "is_audit", // M18 EDP / IS audit
  regulatoryHub: "regulatory_hub", // M19
  governance: "governance", // M20 ACB/Board governance
  riskMis: "risk_mis", // housekeeping KPIs, RBI inspection pack, RMC MIS
  continuousAuditing: "continuous_auditing", // M10
  aiAnalytics: "ai_analytics", // M11
} as const;

export type ModuleFlag = (typeof MODULE_FLAGS)[keyof typeof MODULE_FLAGS];

export const ALL_MODULE_FLAGS: readonly ModuleFlag[] =
  Object.values(MODULE_FLAGS);

export function isModuleFlag(value: string): value is ModuleFlag {
  return (ALL_MODULE_FLAGS as readonly string[]).includes(value);
}
