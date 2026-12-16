/**
 * AEGIS Database Seed Script
 *
 * Seeds the database with demo data for 2 tenants:
 *   1. Apex Sahakari Bank (primary demo tenant with full data)
 *   2. Test Bank B (minimal tenant for isolation testing)
 *
 * Run: pnpm prisma db seed
 */

import {
  PrismaClient,
  Role,
  Severity,
  ObservationStatus,
  ComplianceStatus,
  UcbTier,
  PcaStatus,
  Quarter,
  AuditPlanStatus,
  AnnualPlanStatus,
  EngagementStatus,
  UserStatus,
} from "../src/generated/prisma/client";
import { buildAnnualPlanSnapshot } from "../src/lib/annual-plan-snapshot";
import { PrismaPg } from "@prisma/adapter-pg";
import { withTriggersDetached } from "../src/lib/audit-triggers";
import { assertSafeSeedTarget } from "../src/lib/seed-guard";
import { hashedCredentialAccount } from "../src/lib/credential-account";

const databaseUrl = process.env.DATABASE_OWNER_URL ?? process.env.DATABASE_URL;

assertSafeSeedTarget({
  nodeEnv: process.env.NODE_ENV,
  databaseUrl,
  allowDestructiveSeed: process.env.ALLOW_DESTRUCTIVE_SEED,
});

const adapter = new PrismaPg({ connectionString: databaseUrl as string });
const prisma = new PrismaClient({ adapter });

// ─── Severity / status mappers ───────────────────────────────────────────────

function mapSeverity(s: string): Severity {
  const map: Record<string, Severity> = {
    critical: "CRITICAL",
    high: "HIGH",
    medium: "MEDIUM",
    low: "LOW",
  };
  return map[s.toLowerCase()] ?? "MEDIUM";
}

function mapObservationStatus(s: string): ObservationStatus {
  const map: Record<string, ObservationStatus> = {
    draft: "DRAFT",
    submitted: "SUBMITTED",
    reviewed: "REVIEWED",
    issued: "ISSUED",
    responded: "RESPONSE",
    closed: "CLOSED",
  };
  return map[s.toLowerCase()] ?? "DRAFT";
}

function mapComplianceStatus(s: string): ComplianceStatus {
  const map: Record<string, ComplianceStatus> = {
    compliant: "COMPLIANT",
    partial: "PARTIAL",
    "non-compliant": "NON_COMPLIANT",
    pending: "PENDING",
  };
  return map[s.toLowerCase()] ?? "PENDING";
}

function mapAuditStatus(s: string): AuditPlanStatus {
  const map: Record<string, AuditPlanStatus> = {
    completed: "COMPLETED",
    "in-progress": "IN_PROGRESS",
    planned: "PLANNED",
    "on-hold": "ON_HOLD",
    cancelled: "CANCELLED",
  };
  return map[s.toLowerCase()] ?? "PLANNED";
}

// Map audit type to an Indian fiscal quarter based on date
function dateToQuarter(dateStr: string): Quarter {
  const month = new Date(dateStr).getMonth() + 1; // 1-12
  if (month >= 4 && month <= 6) return "Q1_APR_JUN";
  if (month >= 7 && month <= 9) return "Q2_JUL_SEP";
  if (month >= 10 && month <= 12) return "Q3_OCT_DEC";
  return "Q4_JAN_MAR"; // Jan-Mar
}

function fiscalYear(dateStr: string): number {
  const d = new Date(dateStr);
  const month = d.getMonth() + 1;
  const year = d.getFullYear();
  // Indian fiscal year: Apr 2025 - Mar 2026 → FY 2025
  return month >= 4 ? year : year - 1;
}

async function main() {
  console.log("🌱 Seeding AEGIS database...\n");

  // ─── 1. Clean existing data ──────────────────────────────────────────

  console.log("  Cleaning existing data...");
  // Delete in dependency order (children before parents)
  await prisma.failedLoginAttempt.deleteMany();
  // TRUNCATE, not deleteMany: the audit_log_no_delete rule
  // (prisma/sql/090_audit_log_immutability.sql) turns DELETE into a no-op.
  // AuditChainHead goes with it so no tenant's head points at a vanished row.
  await prisma.$executeRawUnsafe(`TRUNCATE "AuditLog", "AuditChainHead"`);
  // Same for the append-only tables of prisma/sql/095_append_only_tables.sql:
  // their DELETE rules would make the tenant cascade below fail.
  await prisma.$executeRawUnsafe(
    `TRUNCATE "IracException", "IracPosition", "IracRun", "ConcurrentAuditEscalation"`,
  );
  await prisma.emailLog.deleteMany();
  await prisma.dashboardSnapshot.deleteMany();
  await prisma.onboardingProgress.deleteMany();
  await prisma.notificationQueue.deleteMany();
  await prisma.notificationPreference.deleteMany();
  await prisma.boardReport.deleteMany();
  await prisma.observationTimeline.deleteMany();
  await prisma.observationRbiCircular.deleteMany();
  await prisma.evidence.deleteMany();
  await prisma.auditeeResponse.deleteMany();
  await prisma.observation.deleteMany();
  await prisma.complianceRequirement.deleteMany();
  await prisma.userBranchAssignment.deleteMany();
  await prisma.auditEngagement.deleteMany();
  await prisma.auditPlan.deleteMany();
  await prisma.annualAuditPlan.deleteMany();
  await prisma.auditArea.deleteMany();
  await prisma.committeeMeeting.deleteMany();
  await prisma.branch.deleteMany();
  await prisma.zone.deleteMany();
  await prisma.rbiCircular.deleteMany();
  await prisma.account.deleteMany();
  await prisma.session.deleteMany();
  await prisma.verification.deleteMany();
  await prisma.user.deleteMany();
  await prisma.tenant.deleteMany();

  // ─── 2. Create Tenants ───────────────────────────────────────────────

  console.log("  Creating tenants...");

  const tenantA = await prisma.tenant.create({
    data: {
      name: "Apex Sahakari Bank Ltd",
      shortName: "Apex Bank",
      rbiLicenseNo: "UCB-MAH-1985-1234",
      tier: UcbTier.TIER_2,
      state: "Maharashtra",
      city: "Pune",
      scheduledBankStatus: true,
      nabardRegistrationNo: null,
      multiStateLicense: false,
      // DAKSH/PCA fields — nullable for demo (D21)
      dakshScore: null,
      dakshScoreDate: null,
      pcaStatus: PcaStatus.NONE,
      pcaEffectiveDate: null,
      lastRbiInspectionDate: null,
      rbiRiskRating: null,
      // The seed fully provisions this tenant, so it is already onboarded — the
      // dashboard redirect that steers un-onboarded admins into the wizard must
      // not fire for it.
      onboardingCompleted: true,
      onboardingCompletedAt: new Date(),
      settings: {
        defaultLanguage: "en",
        fiscalYearStart: "April",
        timezone: "Asia/Kolkata",
      },
    },
  });

  const tenantB = await prisma.tenant.create({
    data: {
      name: "Test Nagari Sahakari Bank Ltd",
      shortName: "Test Bank B",
      rbiLicenseNo: "UCB-KAR-2000-5678",
      tier: UcbTier.TIER_3,
      state: "Karnataka",
      city: "Bengaluru",
      scheduledBankStatus: false,
      pcaStatus: PcaStatus.NONE,
      onboardingCompleted: true,
      onboardingCompletedAt: new Date(),
      settings: {
        defaultLanguage: "en",
        fiscalYearStart: "April",
        timezone: "Asia/Kolkata",
      },
    },
  });

  console.log(`    ✓ Tenant A: ${tenantA.name} (${tenantA.id})`);
  console.log(`    ✓ Tenant B: ${tenantB.name} (${tenantB.id})`);

  // ─── 3. Create Users with role ARRAYS (D13) ─────────────────────────

  console.log("  Creating users...");

  const userCEO = await prisma.user.create({
    data: {
      email: "rajesh.deshmukh@apexbank.example",
      name: "Rajesh Deshmukh",
      roles: [Role.CEO],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  // Multi-role user: CAE + AUDIT_MANAGER (D13 — small bank dual-hatting)
  const userCAE = await prisma.user.create({
    data: {
      email: "priya.sharma@apexbank.example",
      name: "Priya Sharma",
      roles: [Role.CAE, Role.AUDIT_MANAGER],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  const userCCO = await prisma.user.create({
    data: {
      email: "amit.joshi@apexbank.example",
      name: "Amit Joshi",
      roles: [Role.CCO],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  const userAuditor = await prisma.user.create({
    data: {
      email: "suresh.patil@apexbank.example",
      name: "Suresh Patil",
      roles: [Role.AUDITOR],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  // Multi-role: AUDITEE + AUDITOR (branch manager who also participates in audits)
  const userAuditee = await prisma.user.create({
    data: {
      email: "vikram.kulkarni@apexbank.example",
      name: "Vikram Kulkarni",
      roles: [Role.AUDITEE, Role.AUDITOR],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  // A second maker for RAM. `src/actions/ram/approve-assessment.ts:48` refuses
  // to let the user who computed an assessment approve it, and `ram:approve`
  // belongs to CAE alone — with priya.sharma dual-hatting CAE + AUDIT_MANAGER
  // she was the only user who could compute, so no assessment could ever be
  // approved. Deepa computes, Priya approves: the separation of duties the
  // maker-checker rule is there to enforce.
  const userAuditManager = await prisma.user.create({
    data: {
      email: "deepa.rao@apexbank.example",
      name: "Deepa Rao",
      roles: [Role.AUDIT_MANAGER],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  // LEAD_AUDITOR is the only seeded role carrying `rbia:examine` — without it
  // no user can open the RBIA examination register, add a module selection, or
  // score a statement, which makes the whole fieldwork half of the product
  // unreachable from the UI (found while writing tests/e2e/core-cycle.spec.ts).
  const userLeadAuditor = await prisma.user.create({
    data: {
      email: "neha.kulkarni@apexbank.example",
      name: "Neha Kulkarni",
      roles: [Role.LEAD_AUDITOR],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  // SYSTEM_ADMIN is the only role carrying `admin:system`, which guards
  // Admin → Branch Profiles (tests/e2e/branch-profile.spec.ts).
  const userSystemAdmin = await prisma.user.create({
    data: {
      email: "anil.mehta@apexbank.example",
      name: "Anil Mehta",
      roles: [Role.SYSTEM_ADMIN],
      tenantId: tenantA.id,
      status: UserStatus.ACTIVE,
    },
  });

  // Test Bank B user
  const userBankB = await prisma.user.create({
    data: {
      email: "admin@testbank.example",
      name: "Test Bank Admin",
      roles: [Role.CEO, Role.CAE],
      tenantId: tenantB.id,
      status: UserStatus.ACTIVE,
    },
  });

  const allUsersA = [
    userCEO,
    userCAE,
    userCCO,
    userAuditor,
    userAuditee,
    userAuditManager,
    userLeadAuditor,
    userSystemAdmin,
  ];
  console.log(`    ✓ Created ${allUsersA.length} users for Tenant A`);
  console.log(`    ✓ Created 1 user for Tenant B`);
  console.log(
    `    ✓ Multi-role users: ${userCAE.name} (CAE+AUDIT_MANAGER), ${userAuditee.name} (AUDITEE+AUDITOR), ${userBankB.name} (CEO+CAE)`,
  );

  // ─── 3b. Create Better Auth Accounts (passwords for login) ─────────

  console.log("  Creating auth accounts...");
  const TEST_PASSWORD = "TestPassword123!";
  const allUsers = [...allUsersA, userBankB];
  for (const user of allUsers) {
    await prisma.account.create({
      data: await hashedCredentialAccount(user.id, TEST_PASSWORD),
    });
  }
  console.log(
    `    ✓ Created ${allUsers.length} auth accounts (password: ${TEST_PASSWORD})`,
  );

  // ─── 3c. Create Zones ──────────────────────────────────────────────

  console.log("  Creating zones...");

  const zoneData = [
    { code: "WEST", name: "Western Zone" },
    { code: "EAST", name: "Eastern Zone" },
    { code: "CENTRAL", name: "Central Zone" },
    { code: "NORTH", name: "Northern Zone" },
  ];

  const zones = await Promise.all(
    zoneData.map((z) =>
      prisma.zone.create({
        data: { ...z, tenantId: tenantA.id },
      }),
    ),
  );

  const zoneMap = new Map<string, string>();
  zones.forEach((z) => zoneMap.set(z.code, z.id));

  console.log(`    ✓ Created ${zones.length} zones for Tenant A`);

  // ─── 4. Create Branches ─────────────────────────────────────────────

  console.log("  Creating branches...");

  const branchData = [
    {
      code: "BR001",
      name: "Head Office",
      city: "Pune",
      state: "Maharashtra",
      type: "Head Office",
      hasForex: true,
      hasCurrencyChest: true,
      hasGovtBusiness: true,
      hasLockers: true,
      hasAtm: true,
      loanProducts: ["HOUSING", "GOLD", "VEHICLE", "MSME"],
    },
    {
      code: "BR002",
      name: "Kothrud Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: true,
      hasAtm: true,
      loanProducts: ["HOUSING", "GOLD"],
    },
    {
      code: "BR003",
      name: "Shivajinagar Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: true,
      hasCurrencyChest: false,
      hasGovtBusiness: true,
      hasLockers: true,
      hasAtm: true,
      loanProducts: ["HOUSING", "GOLD", "VEHICLE"],
    },
    {
      code: "BR004",
      name: "Camp Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: false,
      hasAtm: true,
      loanProducts: [],
    },
    {
      code: "BR005",
      name: "Kasar Sai Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: false,
      hasAtm: true,
      loanProducts: ["GOLD"],
    },
    {
      code: "BR006",
      name: "Chinchwad Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: true,
      hasLockers: true,
      hasAtm: true,
      loanProducts: ["HOUSING", "VEHICLE"],
    },
    {
      code: "BR007",
      name: "Pimpri Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: false,
      hasAtm: false,
      loanProducts: [],
    },
    {
      code: "BR008",
      name: "Bibvewadi Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: true,
      hasAtm: true,
      loanProducts: ["HOUSING"],
    },
    {
      code: "BR009",
      name: "Kondhwa Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: false,
      hasAtm: true,
      loanProducts: ["GOLD", "VEHICLE"],
    },
    {
      code: "BR010",
      name: "Hadapsar Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: true,
      hasLockers: false,
      hasAtm: true,
      loanProducts: ["HOUSING", "GOLD"],
    },
    {
      code: "BR011",
      name: "Viman Nagar Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: true,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: true,
      hasAtm: true,
      loanProducts: ["HOUSING", "VEHICLE"],
    },
    {
      code: "BR012",
      name: "Wanowrie Branch",
      city: "Pune",
      state: "Maharashtra",
      type: "Branch",
      hasForex: false,
      hasCurrencyChest: false,
      hasGovtBusiness: false,
      hasLockers: false,
      hasAtm: false,
      loanProducts: [],
    },
  ];

  const branches = await Promise.all(
    branchData.map((b) =>
      prisma.branch.create({
        data: { ...b, tenantId: tenantA.id },
      }),
    ),
  );

  // Test Bank B branch
  const branchB = await prisma.branch.create({
    data: {
      code: "TB001",
      name: "Test Bank HQ",
      city: "Bengaluru",
      state: "Karnataka",
      type: "Head Office",
      tenantId: tenantB.id,
    },
  });

  console.log(`    ✓ Created ${branches.length} branches for Tenant A`);

  // ─── 4b. Seed RAM Parameters ────────────────────────────────────────

  console.log("  Seeding RAM parameters...");

  const ramParametersData = await import(
    "../src/data/seed/ram-parameters.json",
    { with: { type: "json" } }
  ).then((m) => m.default);

  for (const tenantId of [tenantA.id, tenantB.id]) {
    for (const param of ramParametersData) {
      await prisma.ramParameterConfig.upsert({
        where: {
          tenantId_code: { tenantId, code: param.code },
        },
        update: {
          name: param.name,
          category: param.category,
          weight: param.weight,
          maxScore: param.maxScore,
          scoringCriteria: param.scoringCriteria as any,
          displayOrder: param.displayOrder,
        },
        create: {
          tenantId,
          code: param.code,
          name: param.name,
          category: param.category,
          weight: param.weight,
          maxScore: param.maxScore,
          scoringCriteria: param.scoringCriteria as any,
          displayOrder: param.displayOrder,
          isActive: true,
        },
      });
    }
  }

  console.log(
    `    ✓ ${ramParametersData.length} RAM parameters seeded for both tenants`,
  );

  // An empty DRAFT assessment on the last branch, so the RAM scoring flow has
  // somewhere to start. It cannot be created through the UI: the New
  // Assessment dialog's year field is <input type="number"> while
  // CreateRamAssessmentSchema demands /^\d{4}-\d{2}$/, so no value the input
  // accepts can ever validate (filed as a bug; see tests/e2e/core-cycle.spec.ts).
  const wanowrie = branches.find((b) => b.code === "BR012");
  if (wanowrie) {
    await prisma.ramAssessment.create({
      data: {
        tenantId: tenantA.id,
        branchId: wanowrie.id,
        assessmentYear: "2026-27",
        status: "DRAFT",
      },
    });
    console.log("    ✓ 1 DRAFT RAM assessment (BR012, FY2026-27)");
  }

  // ─── 5. Create Audit Areas ──────────────────────────────────────────

  console.log("  Creating audit areas...");

  const auditAreaData = [
    {
      name: "Credit Risk",
      description: "Credit appraisal, sanctioning, monitoring and recovery",
      riskCategory: "HIGH",
    },
    {
      name: "Operational Risk",
      description: "Cash management, reconciliation, and operational processes",
      riskCategory: "MEDIUM",
    },
    {
      name: "Compliance",
      description: "Regulatory compliance with RBI circulars and PMLA",
      riskCategory: "HIGH",
    },
    {
      name: "IT Systems",
      description: "Information security, CBS, and IT infrastructure",
      riskCategory: "HIGH",
    },
    {
      name: "Treasury",
      description: "Investment portfolio, SLR/CRR maintenance",
      riskCategory: "MEDIUM",
    },
    {
      name: "Deposit Operations",
      description: "Deposit mobilization, interest rate compliance",
      riskCategory: "LOW",
    },
    {
      name: "Governance",
      description: "Board oversight, committee functioning, policy adherence",
      riskCategory: "MEDIUM",
    },
  ];

  const auditAreas = await Promise.all(
    auditAreaData.map((a) =>
      prisma.auditArea.create({
        data: { ...a, tenantId: tenantA.id },
      }),
    ),
  );

  // Map area names to IDs for later reference
  const areaMap = new Map<string, string>();
  auditAreas.forEach((a) => areaMap.set(a.name, a.id));

  // Test Bank B audit area
  await prisma.auditArea.create({
    data: {
      name: "General Audit",
      description: "General audit area for testing",
      tenantId: tenantB.id,
    },
  });

  console.log(`    ✓ Created ${auditAreas.length} audit areas for Tenant A`);

  // ─── 6. Create RBI Circulars (global — no tenantId) ─────────────────

  console.log("  Creating RBI circulars...");

  const circularData = [
    {
      circularNumber: "RBI/2023-24/117",
      title: "Revised Basel III Capital Guidelines for UCBs",
      issuedDate: new Date("2023-10-20"),
    },
    {
      circularNumber: "RBI/2022-23/153",
      title: "Cyber Security Framework for UCBs",
      issuedDate: new Date("2022-12-15"),
    },
    {
      circularNumber: "RBI/2021-22/108",
      title: "Asset Liability Management Guidelines for UCBs",
      issuedDate: new Date("2021-09-30"),
    },
    {
      circularNumber: "RBI/2023-24/075",
      title: "KYC/AML Compliance for Co-operative Banks",
      issuedDate: new Date("2023-07-15"),
    },
    {
      circularNumber: "RBI/2024-25/012",
      title: "Priority Sector Lending Targets for UCBs",
      issuedDate: new Date("2024-04-10"),
    },
    {
      circularNumber: "RBI/2023-24/089",
      title: "Income Recognition and NPA Guidelines for UCBs",
      issuedDate: new Date("2023-08-20"),
    },
    {
      circularNumber: "RBI/2024-25/045",
      title: "Governance Standards for Urban Co-operative Banks",
      issuedDate: new Date("2024-06-15"),
    },
    {
      circularNumber: "RBI/2022-23/178",
      title: "Deposits and Interest Rate Guidelines",
      issuedDate: new Date("2023-02-10"),
    },
  ];

  const circulars = await Promise.all(
    circularData.map((c) => prisma.rbiCircular.create({ data: c })),
  );

  const circularMap = new Map<string, string>();
  circulars.forEach((c) => circularMap.set(c.circularNumber, c.id));

  console.log(`    ✓ Created ${circulars.length} RBI circulars (global)`);

  // ─── 7. Create Audit Plans with Indian Fiscal Year Quarters (D16) ───

  console.log("  Creating audit plans...");

  const auditPlanConfigs = [
    {
      year: 2025,
      quarter: Quarter.Q2_JUL_SEP,
      status: AuditPlanStatus.COMPLETED,
      startDate: "2025-07-15",
      endDate: "2025-09-30",
    },
    {
      year: 2025,
      quarter: Quarter.Q3_OCT_DEC,
      status: AuditPlanStatus.IN_PROGRESS,
      startDate: "2025-10-01",
      endDate: "2025-12-31",
    },
    {
      year: 2025,
      quarter: Quarter.Q4_JAN_MAR,
      status: AuditPlanStatus.PLANNED,
      startDate: "2026-01-01",
      endDate: "2026-03-31",
    },
    {
      year: 2026,
      quarter: Quarter.Q1_APR_JUN,
      status: AuditPlanStatus.PLANNED,
      startDate: "2026-04-01",
      endDate: "2026-06-30",
    },
  ];

  // Annual plans (core-cycle gaps §1). FY 2025-26 is a BOARD_APPROVED v1 in
  // both tenants, so the seeded engagements under it are not held at the
  // annual plan gate (PLANNED -> TEAM_ASSIGNED). FY 2026-27 deliberately has
  // none: its Q1 row stays ad hoc, and the e2e core cycle generates that
  // year's plan as a fresh draft (a seeded approved plan would refuse the
  // commit with "Revise the plan first").
  const annualPlanA = await prisma.annualAuditPlan.create({
    data: {
      tenantId: tenantA.id,
      fiscalYear: 2025,
      version: 1,
      status: AnnualPlanStatus.BOARD_APPROVED,
      createdById: userAuditManager.id,
      submittedById: userAuditManager.id,
      submittedAt: new Date("2025-03-10"),
      approvedById: userCAE.id,
      approvedAt: new Date("2025-03-14"),
      boardResolutionRef: "ACB/2024-25/11",
      boardApprovedAt: new Date("2025-03-28"),
      boardRecordedById: userCAE.id,
    },
  });
  // Tenant B has one user (CEO + CAE), so the seed records only the approval.
  const annualPlanB = await prisma.annualAuditPlan.create({
    data: {
      tenantId: tenantB.id,
      fiscalYear: 2025,
      version: 1,
      status: AnnualPlanStatus.BOARD_APPROVED,
      createdById: userBankB.id,
      approvedById: userBankB.id,
      approvedAt: new Date("2025-03-20"),
      boardResolutionRef: "ACB/2024-25/04",
      boardApprovedAt: new Date("2025-03-31"),
      boardRecordedById: userBankB.id,
    },
  });

  const auditPlans = await Promise.all(
    auditPlanConfigs.map((ap) =>
      prisma.auditPlan.create({
        data: {
          tenantId: tenantA.id,
          year: ap.year,
          quarter: ap.quarter,
          status: ap.status,
          startDate: new Date(ap.startDate),
          endDate: new Date(ap.endDate),
          annualPlanId: ap.year === 2025 ? annualPlanA.id : null,
        },
      }),
    ),
  );

  // Test Bank B audit plan
  await prisma.auditPlan.create({
    data: {
      tenantId: tenantB.id,
      year: 2025,
      quarter: Quarter.Q3_OCT_DEC,
      status: AuditPlanStatus.PLANNED,
      annualPlanId: annualPlanB.id,
    },
  });

  console.log(`    ✓ Created ${auditPlans.length} audit plans for Tenant A`);

  // ─── 8. Create Audit Engagements ────────────────────────────────────

  console.log("  Creating audit engagements...");

  // Map branch codes to IDs
  const branchMap = new Map<string, string>();
  branches.forEach((b) => branchMap.set(b.code, b.id));

  const engagementData = [
    // Q2 2025 (completed)
    {
      planIdx: 0,
      branchCode: "BR002",
      area: "Credit Risk",
      status: EngagementStatus.COMPLETED,
      assignedTo: userCAE.id,
    },
    {
      planIdx: 0,
      branchCode: "BR004",
      area: "Operational Risk",
      status: EngagementStatus.COMPLETED,
      assignedTo: userAuditor.id,
    },
    // Q3 2025 (in progress)
    {
      planIdx: 1,
      branchCode: "BR001",
      area: "IT Systems",
      status: EngagementStatus.IN_PROGRESS,
      assignedTo: userAuditee.id,
    },
    {
      planIdx: 1,
      branchCode: "BR001",
      area: "Credit Risk",
      status: EngagementStatus.IN_PROGRESS,
      assignedTo: userCAE.id,
    },
    {
      planIdx: 1,
      branchCode: "BR007",
      area: "Treasury",
      status: EngagementStatus.PLANNED,
      assignedTo: userAuditor.id,
    },
    // Q4 2025 (planned)
    {
      planIdx: 2,
      branchCode: "BR001",
      area: "Compliance",
      status: EngagementStatus.PLANNED,
      assignedTo: userCCO.id,
    },
    {
      planIdx: 2,
      branchCode: "BR001",
      area: "Governance",
      status: EngagementStatus.PLANNED,
      assignedTo: userCAE.id,
    },
  ];

  let engagementCount = 0;
  for (const eng of engagementData) {
    await prisma.auditEngagement.create({
      data: {
        auditPlanId: auditPlans[eng.planIdx].id,
        tenantId: tenantA.id,
        branchId: branchMap.get(eng.branchCode) ?? null,
        auditAreaId: areaMap.get(eng.area) ?? null,
        assignedToId: eng.assignedTo,
        status: eng.status,
      },
    });
    engagementCount++;
  }

  console.log(
    `    ✓ Created ${engagementCount} audit engagements for Tenant A`,
  );

  // Freeze each approved annual plan's schedule, as submit would have.
  for (const annualPlan of [annualPlanA, annualPlanB]) {
    const engagements = await prisma.auditEngagement.findMany({
      where: {
        tenantId: annualPlan.tenantId,
        auditPlan: { annualPlanId: annualPlan.id },
      },
      select: {
        id: true,
        status: true,
        auditType: true,
        scheduledStartDate: true,
        completionDate: true,
        auditPlan: { select: { quarter: true } },
        branch: {
          select: {
            code: true,
            name: true,
            ramScore: true,
            auditFrequency: true,
          },
        },
      },
    });
    await prisma.annualAuditPlan.update({
      where: { id: annualPlan.id },
      data: {
        snapshot: buildAnnualPlanSnapshot({
          fiscalYear: annualPlan.fiscalYear,
          version: annualPlan.version,
          takenAt:
            annualPlan.submittedAt ?? annualPlan.approvedAt ?? new Date(),
          engagements,
        }),
      },
    });
  }
  console.log(
    "    ✓ Annual plan FY 2025-26 v1 (ACB approved) for both tenants",
  );

  // ─── 9. Create Compliance Requirements ──────────────────────────────

  console.log("  Creating compliance requirements...");

  // Map category IDs from demo data to RBI circular references
  const categoryToCircular: Record<string, string> = {
    "market-risk": "RBI/2023-24/117",
    "credit-risk": "RBI/2023-24/089",
    "kyc-aml": "RBI/2023-24/075",
    "it-security": "RBI/2022-23/153",
    governance: "RBI/2024-25/045",
    psl: "RBI/2024-25/012",
    alm: "RBI/2021-22/108",
    deposit: "RBI/2022-23/178",
  };

  // Load compliance data
  const complianceJson =
    await import("../src/data/seed/compliance-requirements.json");
  const complianceReqs = complianceJson.complianceRequirements;

  // Assign owner based on category
  const categoryOwnerMap: Record<string, string> = {
    "market-risk": userCCO.id,
    "credit-risk": userAuditor.id,
    "kyc-aml": userCCO.id,
    "it-security": userAuditee.id,
    governance: userCEO.id,
    psl: userAuditor.id,
    alm: userCCO.id,
    deposit: userAuditor.id,
    operations: userCAE.id,
    treasury: userAuditor.id,
  };

  let complianceCount = 0;
  for (const req of complianceReqs) {
    const circularRef = categoryToCircular[req.categoryId];
    await prisma.complianceRequirement.create({
      data: {
        tenantId: tenantA.id,
        requirement: `${req.title}: ${req.description}`,
        category: req.categoryId,
        status: mapComplianceStatus(req.status),
        rbiCircularId: circularRef
          ? (circularMap.get(circularRef) ?? null)
          : null,
        nextReviewDate: req.nextReviewDate
          ? new Date(req.nextReviewDate)
          : null,
        ownerId: categoryOwnerMap[req.categoryId] ?? userCCO.id,
      },
    });
    complianceCount++;
  }

  // Test Bank B compliance req
  await prisma.complianceRequirement.create({
    data: {
      tenantId: tenantB.id,
      requirement: "Maintain CRAR >= 9%",
      category: "market-risk",
      status: ComplianceStatus.PENDING,
      ownerId: userBankB.id,
    },
  });

  console.log(
    `    ✓ Created ${complianceCount} compliance requirements for Tenant A`,
  );

  // ─── 10. Create Observations (Findings) ─────────────────────────────

  console.log("  Creating observations...");

  // Observation.moduleId is a required FK. The real per-domain AuditModule
  // rows come from scripts/backfill/module-native.ts (run against real
  // ExaminationNode content), which this seed doesn't create — so give
  // seeded observations one generic module to satisfy the FK.
  const genModuleA = await prisma.auditModule.upsert({
    where: { tenantId_code: { tenantId: tenantA.id, code: "GEN" } },
    update: {},
    create: {
      tenantId: tenantA.id,
      code: "GEN",
      name: "General",
      domain: "OTHER",
      kinds: ["CHECKLIST"],
    },
  });
  const genModuleB = await prisma.auditModule.upsert({
    where: { tenantId_code: { tenantId: tenantB.id, code: "GEN" } },
    update: {},
    create: {
      tenantId: tenantB.id,
      code: "GEN",
      name: "General",
      domain: "OTHER",
      kinds: ["CHECKLIST"],
    },
  });

  const findingsJson = await import("../src/data/seed/findings.json");
  const findings = findingsJson.findings;

  // Map finding categories to audit area names
  const categoryToArea: Record<string, string> = {
    "Capital Adequacy": "Compliance",
    "Asset Liability Management": "Treasury",
    "Cyber Security": "IT Systems",
    "Credit Risk": "Credit Risk",
    Operations: "Operational Risk",
    Governance: "Governance",
    Treasury: "Treasury",
    "Deposit Operations": "Deposit Operations",
    "Priority Sector Lending": "Credit Risk",
  };

  // Assign auditors cyclically
  const auditorPool = [userCAE.id, userAuditor.id, userAuditee.id];

  let obsCount = 0;
  for (let i = 0; i < findings.length; i++) {
    const f = findings[i];
    const areaName = categoryToArea[f.category] ?? "Operational Risk";
    const assignedToId = auditorPool[i % auditorPool.length];

    // Assign to a branch based on index
    const branchIdx = i % branches.length;

    const observation = await prisma.observation.create({
      data: {
        tenantId: tenantA.id,
        title: f.title,
        description: `${f.observation}\n\nCriteria: ${f.riskImpact}\n\nRoot cause: ${f.rootCause}`,
        recommendation: f.actionPlan,
        severity: mapSeverity(f.severity),
        status: mapObservationStatus(f.status),
        pertainsTo: "OPERATIONS",
        moduleId: genModuleA.id,
        assignedToId,
        branchId: branches[branchIdx].id,
        auditAreaId: areaMap.get(areaName) ?? auditAreas[0].id,
        createdById: userCAE.id,
        dueDate: f.targetDate ? new Date(f.targetDate) : null,
        statusUpdatedAt: new Date(f.updatedAt),
      },
    });

    // Create timeline events for this observation
    if (f.timeline && f.timeline.length > 0) {
      for (const tl of f.timeline) {
        await prisma.observationTimeline.create({
          data: {
            observationId: observation.id,
            tenantId: tenantA.id,
            event: tl.action,
            createdById: userCAE.id, // Simplified — assign to CAE
            createdAt: new Date(tl.date),
          },
        });
      }
    }

    obsCount++;
  }

  // Test Bank B observation
  await prisma.observation.create({
    data: {
      tenantId: tenantB.id,
      title: "Test Bank Finding — Cash Reserve",
      description:
        "CRR maintenance below threshold. Criteria: RBI minimum CRR requirement. Root cause: Liquidity management gap.",
      recommendation: "Improve daily CRR monitoring",
      severity: Severity.MEDIUM,
      status: ObservationStatus.DRAFT,
      pertainsTo: "FINANCE",
      moduleId: genModuleB.id,
      branchId: branchB.id,
      createdById: userBankB.id,
    },
  });

  console.log(
    `    ✓ Created ${obsCount} observations with timeline events for Tenant A`,
  );

  // Phase 2-6 module seeders (audit universe, risk register, control library,
  // issues, QA self-assessment, concurrent audit, regulatory hub, governance,
  // housekeeping, investments, IS audit) were removed here: those modules
  // stay in AEGIS 1.x until ported behind feature flags (see CLAUDE.md "What
  // is not here, on purpose"), and seeding tables no page or action reads was
  // dead work that also made `pnpm db:seed` depend on JSON fixtures the 2.0
  // seed never carried over. Report templates and the audit calendar are
  // real 2.0 features and keep their seed data below.

  // ─── Phase 2: Report Templates ───────────────────────────────────────────────
  console.log("  Seeding report templates...");
  const reportTemplatesData = await import(
    "../src/data/seed/report-templates.json",
    {
      with: { type: "json" },
    }
  ).then((m) => m.default);

  for (const template of reportTemplatesData) {
    await prisma.reportTemplate.create({
      data: {
        id: template.id,
        tenantId: tenantA.id,
        name: template.name,
        category: template.category,
        versionNumber: template.versionNumber,
        isActive: template.isActive,
        templateData: template.templateData,
        createdById: userCAE.id,
      },
    });
  }
  console.log(`    ✓ Created ${reportTemplatesData.length} report templates`);

  // ─── M15: Concurrent audit scope templates (RBI-aligned, SDD p.60) ──────────
  // Seeded for every tenant; the module stays off until its feature flag is set.
  console.log("  Seeding concurrent audit scope templates...");
  const concurrentTemplatesData = await import(
    "../src/data/seed/concurrent-audit-templates.json",
    {
      with: { type: "json" },
    }
  ).then((m) => m.default);

  await prisma.concurrentAuditTemplate.createMany({
    data: concurrentTemplatesData.map((t) => ({
      tenantId: tenantA.id,
      scopeArea: t.scopeArea,
      name: t.name,
      description: t.description,
      checklistItems: t.checklistItems,
    })),
  });
  console.log(
    `    ✓ Created ${concurrentTemplatesData.length} concurrent audit templates`,
  );

  // ─── Phase 2: Calendar Events ────────────────────────────────────────────────
  console.log("  Seeding calendar events...");
  const calendarEventsData = await import(
    "../src/data/seed/calendar-events.json",
    {
      with: { type: "json" },
    }
  ).then((m) => m.default);

  for (const event of calendarEventsData) {
    const branchId = event.branchCode
      ? (branchMap.get(event.branchCode) ?? null)
      : null;

    await prisma.auditCalendar.create({
      data: {
        id: event.id,
        tenantId: tenantA.id,
        title: event.title,
        eventType: event.eventType,
        startDate: new Date(event.startDate),
        endDate: event.endDate ? new Date(event.endDate) : null,
        allDay: event.allDay,
        branchId,
        recurrenceRule: event.recurrenceRule,
        description: event.description,
      },
    });
  }
  console.log(`    ✓ Created ${calendarEventsData.length} calendar events`);

  // ─── Summary ────────────────────────────────────────────────────────

  console.log("\n✅ Seed complete!\n");
  console.log("  Tenant A (Apex Sahakari Bank):");
  console.log(`    - ${allUsersA.length} users (2 multi-role)`);
  console.log(`    - ${zones.length} zones`);
  console.log(`    - ${branches.length} branches`);
  console.log(`    - ${auditAreas.length} audit areas`);
  console.log(
    `    - ${auditPlans.length} audit plans (Indian fiscal quarters)`,
  );
  console.log(`    - ${engagementCount} audit engagements`);
  console.log(`    - ${complianceCount} compliance requirements`);
  console.log(`    - ${obsCount} observations with timeline events`);
  console.log("  Tenant B (Test Nagari Sahakari Bank):");
  console.log("    - 1 user (CEO+CAE dual role)");
  console.log("    - 1 branch, 1 audit area, 1 audit plan");
  console.log("    - 1 compliance requirement, 1 observation");
  console.log(`\n  Global: ${circulars.length} RBI circulars\n`);
}

// Seeded rows carry no audit history by design: there is no Actor to
// attribute them to, and fabricating a trail for demo data would be dishonest
// in a product sold on audit integrity. Without this the trigger inserts a
// NULL tenantId into AuditLog's NOT NULL column and the seed aborts — which is
// what forced a manual DROP TRIGGER during the 2026-08 bootstrap.
withTriggersDetached(prisma, main)
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
