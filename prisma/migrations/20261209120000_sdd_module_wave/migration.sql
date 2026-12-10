-- CreateEnum
CREATE TYPE "IracAssetClass" AS ENUM ('STANDARD', 'SUB_STANDARD', 'DOUBTFUL_1', 'DOUBTFUL_2', 'DOUBTFUL_3', 'LOSS');

-- CreateEnum
CREATE TYPE "IracFacilityType" AS ENUM ('TERM_LOAN', 'CC_OD', 'BILLS', 'AGRI_SHORT', 'AGRI_LONG');

-- CreateEnum
CREATE TYPE "IracSector" AS ENUM ('AGRICULTURE', 'SME', 'CRE', 'CRE_RH', 'HOUSING', 'OTHER');

-- CreateEnum
CREATE TYPE "IracDeviationType" AS ENUM ('DELAYED_NPA_RECOGNITION', 'UNDER_CLASSIFICATION', 'OVER_CLASSIFICATION', 'PROVISION_SHORTFALL');

-- CreateEnum
CREATE TYPE "QaCycleKind" AS ENUM ('INTERNAL_ANNUAL', 'EXTERNAL_PERIODIC');

-- CreateEnum
CREATE TYPE "QaCycleStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "QaActionStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ConcurrentAuditPeriodicity" AS ENUM ('WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "ConcurrentPeriodStatus" AS ENUM ('OPEN', 'SUBMITTED');

-- CreateEnum
CREATE TYPE "ConcurrentEntryStatus" AS ENUM ('SATISFACTORY', 'EXCEPTION', 'SERIOUS_IRREGULARITY');

-- CreateEnum
CREATE TYPE "CaDomain" AS ENUM ('DEPOSITS', 'LOANS', 'GL', 'TRANSACTIONS', 'KYC', 'STAFF');

-- CreateEnum
CREATE TYPE "CaRuleCategory" AS ENUM ('CREDIT', 'CASH', 'KYC_AML', 'NPA', 'OPERATIONAL', 'STAFF');

-- CreateEnum
CREATE TYPE "DataExceptionStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'EXPLAINED', 'ESCALATED', 'CLOSED');

-- DropIndex
DROP INDEX "RegulatoryObservation_tenantId_referenceNo_key";

-- AlterTable
ALTER TABLE "AuditUniverseEntity" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "RiskRegister" ADD COLUMN     "controlEffectiveness" TEXT NOT NULL DEFAULT 'ADEQUATE',
ADD COLUMN     "impact" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "lastAuditedAt" TIMESTAMP(3),
ADD COLUMN     "likelihood" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "nextReviewDue" TIMESTAMP(3),
ADD COLUMN     "riskOwnerId" UUID;

-- AlterTable
ALTER TABLE "KeyRiskIndicator" ADD COLUMN     "direction" TEXT NOT NULL DEFAULT 'HIGHER_IS_WORSE',
ADD COLUMN     "unit" TEXT;

-- AlterTable
ALTER TABLE "ControlLibrary" ADD COLUMN     "auditAreaId" UUID,
ADD COLUMN     "branchTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "controlObjective" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "TestProcedure" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "procedureCode" TEXT,
ADD COLUMN     "sampleGuidance" TEXT,
ADD COLUMN     "testType" TEXT NOT NULL DEFAULT 'OPERATING';

-- AlterTable
ALTER TABLE "WorkProgramItem" ADD COLUMN     "actualSampleSize" INTEGER,
ADD COLUMN     "raisedObservationId" UUID,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" UUID,
ADD COLUMN     "workpaperRef" TEXT;

-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "closedById" UUID,
ADD COLUMN     "closureRemarks" TEXT,
ADD COLUMN     "closureRequestedAt" TIMESTAMP(3),
ADD COLUMN     "closureRequestedById" UUID,
ADD COLUMN     "dueDate" DATE,
ADD COLUMN     "issueCode" TEXT,
ADD COLUMN     "raisedById" UUID,
ADD COLUMN     "residualRiskAccepted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sourceReference" TEXT;

-- AlterTable
ALTER TABLE "ActionPlan" ADD COLUMN     "createdById" UUID,
ADD COLUMN     "dueDateRevisions" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "priority" TEXT NOT NULL DEFAULT 'SHORT_TERM',
ADD COLUMN     "revisedDueDate" TIMESTAMP(3),
ALTER COLUMN "status" SET DEFAULT 'NOT_STARTED';

-- AlterTable
ALTER TABLE "QaSelfAssessment" ADD COLUMN     "criterionCode" TEXT,
ADD COLUMN     "cycleId" UUID,
ADD COLUMN     "ratedAt" TIMESTAMP(3),
ADD COLUMN     "ratedById" UUID,
ADD COLUMN     "remarks" TEXT;

-- AlterTable
ALTER TABLE "RegulatoryObservation" ADD COLUMN     "atrApprovedAt" TIMESTAMP(3),
ADD COLUMN     "atrApprovedById" UUID,
ADD COLUMN     "atrPreparedById" UUID,
ADD COLUMN     "atrReviewRequestedAt" TIMESTAMP(3),
ADD COLUMN     "createdById" UUID,
ADD COLUMN     "dateReceived" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "escalationLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rbiComments" TEXT,
ADD COLUMN     "reopenCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "responseDueDate" DATE,
ADD COLUMN     "riskCategory" TEXT,
ADD COLUMN     "submissionReference" TEXT,
ADD COLUMN     "submittedById" UUID;

-- AlterTable
ALTER TABLE "PolicyDocument" ADD COLUMN     "boardMinutesRef" TEXT,
ADD COLUMN     "lastReviewDate" DATE,
ADD COLUMN     "ownerId" UUID,
ADD COLUMN     "reviewFrequencyMonths" INTEGER NOT NULL DEFAULT 12;

-- AlterTable
ALTER TABLE "Committee" ADD COLUMN     "committeeType" TEXT NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "compositionRequirements" TEXT,
ADD COLUMN     "meetingFrequency" TEXT,
ADD COLUMN     "minMeetingsPerYear" INTEGER,
ADD COLUMN     "quorum" INTEGER;

-- AlterTable
ALTER TABLE "CommitteeMember" ADD COLUMN     "appointedDate" DATE,
ADD COLUMN     "isFinanceExpert" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "qualificationNotes" TEXT;

-- AlterTable
ALTER TABLE "CommitteeMeeting" ADD COLUMN     "agendaPack" JSONB,
ADD COLUMN     "agendaPackAt" TIMESTAMP(3),
ADD COLUMN     "minutesText" TEXT,
ADD COLUMN     "quorumMet" BOOLEAN,
ADD COLUMN     "reportsPresented" JSONB,
ADD COLUMN     "title" TEXT;

-- AlterTable
ALTER TABLE "InvestmentRecord" ADD COLUMN     "holdingForm" TEXT,
ADD COLUMN     "maturityDate" DATE,
ADD COLUMN     "rating" TEXT,
ADD COLUMN     "securityName" TEXT;

-- AlterTable
ALTER TABLE "ApplicationInventory" ADD COLUMN     "appType" TEXT NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "internetFacing" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "slaRef" TEXT,
ADD COLUMN     "visitorialRights" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "VendorRiskAssessment" ADD COLUMN     "assessedById" UUID,
ADD COLUMN     "bcpTested" BOOLEAN,
ADD COLUMN     "dataLocalised" BOOLEAN,
ADD COLUMN     "exitPlan" BOOLEAN,
ADD COLUMN     "nextReviewDate" TIMESTAMP(3),
ADD COLUMN     "rightToAudit" BOOLEAN,
ADD COLUMN     "riskScore" INTEGER,
ADD COLUMN     "securityCertified" BOOLEAN,
ADD COLUMN     "subcontracting" BOOLEAN;

-- AlterTable
ALTER TABLE "IsAuditChecklist" ADD COLUMN     "applicationId" UUID,
ADD COLUMN     "templateCode" TEXT,
ADD COLUMN     "templateVersion" TEXT;

-- CreateTable
CREATE TABLE "ActionPlanMilestone" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "actionPlanId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "targetDate" DATE NOT NULL,
    "weightPct" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "completedAt" TIMESTAMP(3),
    "completedById" UUID,
    "overdueNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActionPlanMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulatoryParaAction" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "regulatoryObservationId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "ownerDepartment" TEXT,
    "ownerBranchId" UUID,
    "ownerUserId" UUID,
    "targetDate" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMP(3),
    "completionNote" TEXT,
    "linkedObservationId" UUID,
    "linkedComplianceItemId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatoryParaAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulatoryAtrEvent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "regulatoryObservationId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "comment" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegulatoryAtrEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsDrDrill" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "drillType" TEXT NOT NULL,
    "scope" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "plannedDate" TIMESTAMP(3) NOT NULL,
    "conductedDate" TIMESTAMP(3),
    "rtoTargetMinutes" INTEGER NOT NULL,
    "rpoTargetMinutes" INTEGER NOT NULL,
    "rtoAchievedMinutes" INTEGER,
    "rpoAchievedMinutes" INTEGER,
    "outcome" TEXT,
    "issues" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IsDrDrill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IracImport" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "asOnDate" DATE NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "acceptedRows" INTEGER NOT NULL,
    "rejectedRows" INTEGER NOT NULL,
    "validationErrors" JSONB,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IracImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IracLoanRecord" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "accountNo" TEXT NOT NULL,
    "borrowerName" TEXT,
    "product" TEXT NOT NULL,
    "facilityType" "IracFacilityType" NOT NULL DEFAULT 'TERM_LOAN',
    "sector" "IracSector" NOT NULL DEFAULT 'OTHER',
    "sanctionLimit" DECIMAL(18,2) NOT NULL,
    "outstanding" DECIMAL(18,2) NOT NULL,
    "overdueSince" DATE,
    "dpd" INTEGER NOT NULL,
    "securityValue" DECIMAL(18,2) NOT NULL,
    "bankClassification" "IracAssetClass" NOT NULL,
    "bankProvision" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IracLoanRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IracRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "asOnDate" DATE NOT NULL,
    "parameterVersion" INTEGER NOT NULL,
    "parametersSnapshot" JSONB NOT NULL,
    "inputsHash" TEXT NOT NULL,
    "outputsHash" TEXT NOT NULL,
    "outputsSummary" JSONB NOT NULL,
    "accountCount" INTEGER NOT NULL,
    "exceptionCount" INTEGER NOT NULL,
    "runById" UUID NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IracRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IracPosition" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "recordId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "accountNo" TEXT NOT NULL,
    "dpd" INTEGER NOT NULL,
    "npaDate" DATE,
    "computedClassification" "IracAssetClass" NOT NULL,
    "computedProvision" DECIMAL(18,2) NOT NULL,
    "securedPortion" DECIMAL(18,2) NOT NULL,
    "unsecuredPortion" DECIMAL(18,2) NOT NULL,
    "bankClassification" "IracAssetClass" NOT NULL,
    "bankProvision" DECIMAL(18,2) NOT NULL,
    "provisionShortfall" DECIMAL(18,2) NOT NULL,
    "deviations" "IracDeviationType"[],

    CONSTRAINT "IracPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IracException" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "positionId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "accountNo" TEXT NOT NULL,
    "type" "IracDeviationType" NOT NULL,
    "severity" "Severity" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "detail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IracException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditUniverseCoverage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "entityId" UUID NOT NULL,
    "auditType" TEXT NOT NULL,
    "frequencyOverride" INTEGER,
    "surpriseRequired" BOOLEAN NOT NULL DEFAULT false,
    "lastAuditDate" TIMESTAMP(3),
    "lastAuditRating" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditUniverseCoverage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QaAssessmentCycle" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "kind" "QaCycleKind" NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "frameworkVersion" TEXT NOT NULL,
    "status" "QaCycleStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "externalAssessor" TEXT,
    "overallRating" TEXT,
    "summary" TEXT,
    "completedById" UUID,
    "completedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QaAssessmentCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QaImprovementAction" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "cycleId" UUID NOT NULL,
    "assessmentId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" UUID NOT NULL,
    "targetDate" DATE NOT NULL,
    "status" "QaActionStatus" NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMP(3),
    "closureNote" TEXT,
    "issueId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QaImprovementAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConcurrentAuditAssignment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "auditorId" UUID NOT NULL,
    "firmName" TEXT,
    "firmRegistrationNo" TEXT,
    "branchId" UUID,
    "hoFunction" TEXT,
    "periodicity" "ConcurrentAuditPeriodicity" NOT NULL DEFAULT 'MONTHLY',
    "templateIds" UUID[],
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConcurrentAuditAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConcurrentAuditPeriod" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "status" "ConcurrentPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConcurrentAuditPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConcurrentAuditEntry" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "scopeArea" TEXT NOT NULL,
    "checkpointCode" TEXT NOT NULL,
    "checkpointText" TEXT NOT NULL,
    "status" "ConcurrentEntryStatus" NOT NULL,
    "amountInvolved" DECIMAL(15,2),
    "remarks" TEXT,
    "enteredById" UUID NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "linkedObservationId" UUID,
    "linkedById" UUID,
    "linkedAt" TIMESTAMP(3),

    CONSTRAINT "ConcurrentAuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConcurrentAuditEscalation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "escalatedById" UUID NOT NULL,
    "escalatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recipientIds" UUID[],
    "summary" TEXT NOT NULL,

    CONSTRAINT "ConcurrentAuditEscalation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryLimitConfig" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "brokerSharePct" DECIMAL(7,4) NOT NULL,
    "nonSlrCapPct" DECIMAL(7,4) NOT NULL,
    "nonSlrMinRating" TEXT NOT NULL,
    "htmCeilingPct" DECIMAL(7,4) NOT NULL,
    "singleBankPct" DECIMAL(7,4) NOT NULL,
    "singleBankBasis" TEXT NOT NULL,
    "aggregateInterbankPct" DECIMAL(7,4) NOT NULL,
    "aggregateInterbankBasis" TEXT NOT NULL,
    "ucbToUcbPct" DECIMAL(7,4) NOT NULL,
    "ucbToUcbBasis" TEXT NOT NULL,
    "weakBankProvisionPct" DECIMAL(7,4) NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TreasuryLimitConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryBalanceFigure" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "asOfDate" DATE NOT NULL,
    "totalDeposits" DECIMAL(18,2) NOT NULL,
    "netWorth" DECIMAL(18,2) NOT NULL,
    "source" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryBalanceFigure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovedBroker" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "registrationNo" TEXT,
    "approvedOn" DATE NOT NULL,
    "validUntil" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "remark" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovedBroker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryDeal" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "dealDate" DATE NOT NULL,
    "dealRef" TEXT,
    "isin" TEXT,
    "side" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "brokerName" TEXT,
    "counterpartyType" TEXT NOT NULL,
    "importBatchId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryDeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryReconciliation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "statementDate" DATE NOT NULL,
    "statementFileName" TEXT NOT NULL,
    "matchedCount" INTEGER NOT NULL,
    "differenceCount" INTEGER NOT NULL,
    "registerOnlyCount" INTEGER NOT NULL,
    "statementOnlyCount" INTEGER NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryReconciliationLine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "reconciliationId" UUID NOT NULL,
    "isin" TEXT NOT NULL,
    "registerFace" DECIMAL(18,2),
    "statementFace" DECIMAL(18,2),
    "difference" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "TreasuryReconciliationLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryCertification" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "checklist" JSONB NOT NULL,
    "auditorRemark" TEXT,
    "certifiedById" UUID,
    "certifiedAt" TIMESTAMP(3),
    "reviewRemark" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TreasuryCertification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryBreachNote" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "area" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryBreachNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterbankCounterparty" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "bankType" TEXT NOT NULL,
    "underRbiDirections" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterbankCounterparty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterbankExposure" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "counterpartyId" UUID NOT NULL,
    "asOfDate" DATE NOT NULL,
    "exposureType" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "provisionHeld" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterbankExposure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulatoryMetric" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "quarter" "Quarter" NOT NULL,
    "metricKey" TEXT NOT NULL,
    "value" DECIMAL(18,4) NOT NULL,
    "remarks" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "enteredById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatoryMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HousekeepingThreshold" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "metricType" TEXT NOT NULL,
    "measure" TEXT NOT NULL,
    "amber" DECIMAL(18,2) NOT NULL,
    "red" DECIMAL(18,2) NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HousekeepingThreshold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitteeDecision" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "agendaRef" TEXT,
    "text" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommitteeDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitteeActionItem" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "decisionId" UUID,
    "description" TEXT NOT NULL,
    "ownerId" UUID,
    "dueDate" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMP(3),
    "completionNote" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommitteeActionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardReviewItem" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "dueDayOffset" INTEGER NOT NULL DEFAULT 45,
    "dataSource" TEXT,
    "isMandated" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "committeeId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardReviewItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardReviewCompletion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "reviewItemId" UUID NOT NULL,
    "periodKey" TEXT NOT NULL,
    "completedAt" DATE NOT NULL,
    "completedById" UUID NOT NULL,
    "meetingId" UUID,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoardReviewCompletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyVersion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "fileRef" TEXT,
    "fileName" TEXT,
    "approvalDate" DATE NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "boardMinutesRef" TEXT,
    "changeSummary" TEXT,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaDataUpload" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "domain" "CaDomain" NOT NULL,
    "sourceKind" TEXT NOT NULL DEFAULT 'FILE_UPLOAD',
    "fileName" TEXT NOT NULL,
    "asOfDate" DATE NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "validRows" INTEGER NOT NULL,
    "qualityReport" JSONB NOT NULL,
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaDataUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaDataRow" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "uploadId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "rowKey" TEXT NOT NULL,
    "branchCode" TEXT,
    "data" JSONB NOT NULL,

    CONSTRAINT "CaDataRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaRule" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" "CaRuleCategory" NOT NULL,
    "domain" "CaDomain" NOT NULL,
    "severity" "Severity" NOT NULL,
    "definition" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "packCode" TEXT,
    "packVersion" INTEGER,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CaRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaRuleRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "trigger" TEXT NOT NULL,
    "startedById" UUID,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rulesEvaluated" INTEGER NOT NULL,
    "rowsIngested" INTEGER NOT NULL,
    "rowsTested" INTEGER NOT NULL,
    "matches" INTEGER NOT NULL,
    "exceptionsCreated" INTEGER NOT NULL,
    "results" JSONB NOT NULL,

    CONSTRAINT "CaRuleRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataException" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "uploadId" UUID,
    "fingerprint" TEXT NOT NULL,
    "rowRef" TEXT NOT NULL,
    "branchCode" TEXT,
    "branchId" UUID,
    "severity" "Severity" NOT NULL,
    "status" "DataExceptionStatus" NOT NULL DEFAULT 'OPEN',
    "summary" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "assigneeId" UUID,
    "notes" TEXT,
    "observationId" UUID,
    "engagementId" UUID,
    "statusChangedById" UUID,
    "statusChangedAt" TIMESTAMP(3),
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataException_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActionPlanMilestone_tenantId_idx" ON "ActionPlanMilestone"("tenantId");

-- CreateIndex
CREATE INDEX "ActionPlanMilestone_actionPlanId_idx" ON "ActionPlanMilestone"("actionPlanId");

-- CreateIndex
CREATE INDEX "ActionPlanMilestone_tenantId_status_targetDate_idx" ON "ActionPlanMilestone"("tenantId", "status", "targetDate");

-- CreateIndex
CREATE INDEX "RegulatoryParaAction_tenantId_idx" ON "RegulatoryParaAction"("tenantId");

-- CreateIndex
CREATE INDEX "RegulatoryParaAction_regulatoryObservationId_idx" ON "RegulatoryParaAction"("regulatoryObservationId");

-- CreateIndex
CREATE INDEX "RegulatoryParaAction_ownerUserId_idx" ON "RegulatoryParaAction"("ownerUserId");

-- CreateIndex
CREATE INDEX "RegulatoryAtrEvent_tenantId_idx" ON "RegulatoryAtrEvent"("tenantId");

-- CreateIndex
CREATE INDEX "RegulatoryAtrEvent_regulatoryObservationId_createdAt_idx" ON "RegulatoryAtrEvent"("regulatoryObservationId", "createdAt");

-- CreateIndex
CREATE INDEX "IsDrDrill_tenantId_idx" ON "IsDrDrill"("tenantId");

-- CreateIndex
CREATE INDEX "IsDrDrill_applicationId_idx" ON "IsDrDrill"("applicationId");

-- CreateIndex
CREATE INDEX "IsDrDrill_tenantId_plannedDate_idx" ON "IsDrDrill"("tenantId", "plannedDate");

-- CreateIndex
CREATE INDEX "IracImport_tenantId_asOnDate_idx" ON "IracImport"("tenantId", "asOnDate");

-- CreateIndex
CREATE UNIQUE INDEX "IracImport_tenantId_id_key" ON "IracImport"("tenantId", "id");

-- CreateIndex
CREATE INDEX "IracLoanRecord_tenantId_idx" ON "IracLoanRecord"("tenantId");

-- CreateIndex
CREATE INDEX "IracLoanRecord_importId_branchId_idx" ON "IracLoanRecord"("importId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "IracLoanRecord_importId_accountNo_key" ON "IracLoanRecord"("importId", "accountNo");

-- CreateIndex
CREATE INDEX "IracRun_tenantId_completedAt_idx" ON "IracRun"("tenantId", "completedAt");

-- CreateIndex
CREATE INDEX "IracRun_importId_idx" ON "IracRun"("importId");

-- CreateIndex
CREATE UNIQUE INDEX "IracRun_tenantId_id_key" ON "IracRun"("tenantId", "id");

-- CreateIndex
CREATE INDEX "IracPosition_tenantId_idx" ON "IracPosition"("tenantId");

-- CreateIndex
CREATE INDEX "IracPosition_runId_branchId_idx" ON "IracPosition"("runId", "branchId");

-- CreateIndex
CREATE INDEX "IracException_tenantId_idx" ON "IracException"("tenantId");

-- CreateIndex
CREATE INDEX "IracException_runId_branchId_idx" ON "IracException"("runId", "branchId");

-- CreateIndex
CREATE INDEX "IracException_runId_type_idx" ON "IracException"("runId", "type");

-- CreateIndex
CREATE INDEX "AuditUniverseCoverage_tenantId_idx" ON "AuditUniverseCoverage"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "AuditUniverseCoverage_tenantId_id_key" ON "AuditUniverseCoverage"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AuditUniverseCoverage_entityId_auditType_key" ON "AuditUniverseCoverage"("entityId", "auditType");

-- CreateIndex
CREATE INDEX "QaAssessmentCycle_tenantId_idx" ON "QaAssessmentCycle"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "QaAssessmentCycle_tenantId_kind_fiscalYear_key" ON "QaAssessmentCycle"("tenantId", "kind", "fiscalYear");

-- CreateIndex
CREATE UNIQUE INDEX "QaAssessmentCycle_tenantId_id_key" ON "QaAssessmentCycle"("tenantId", "id");

-- CreateIndex
CREATE INDEX "QaImprovementAction_tenantId_idx" ON "QaImprovementAction"("tenantId");

-- CreateIndex
CREATE INDEX "QaImprovementAction_cycleId_idx" ON "QaImprovementAction"("cycleId");

-- CreateIndex
CREATE INDEX "QaImprovementAction_ownerId_status_idx" ON "QaImprovementAction"("ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QaImprovementAction_tenantId_id_key" ON "QaImprovementAction"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ConcurrentAuditAssignment_tenantId_idx" ON "ConcurrentAuditAssignment"("tenantId");

-- CreateIndex
CREATE INDEX "ConcurrentAuditAssignment_tenantId_auditorId_idx" ON "ConcurrentAuditAssignment"("tenantId", "auditorId");

-- CreateIndex
CREATE INDEX "ConcurrentAuditAssignment_tenantId_branchId_idx" ON "ConcurrentAuditAssignment"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "ConcurrentAuditAssignment_tenantId_id_key" ON "ConcurrentAuditAssignment"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ConcurrentAuditPeriod_tenantId_idx" ON "ConcurrentAuditPeriod"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ConcurrentAuditPeriod_assignmentId_periodStart_key" ON "ConcurrentAuditPeriod"("assignmentId", "periodStart");

-- CreateIndex
CREATE UNIQUE INDEX "ConcurrentAuditPeriod_tenantId_id_key" ON "ConcurrentAuditPeriod"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ConcurrentAuditEntry_tenantId_idx" ON "ConcurrentAuditEntry"("tenantId");

-- CreateIndex
CREATE INDEX "ConcurrentAuditEntry_tenantId_status_idx" ON "ConcurrentAuditEntry"("tenantId", "status");

-- CreateIndex
CREATE INDEX "ConcurrentAuditEntry_linkedObservationId_idx" ON "ConcurrentAuditEntry"("linkedObservationId");

-- CreateIndex
CREATE UNIQUE INDEX "ConcurrentAuditEntry_periodId_templateId_checkpointCode_key" ON "ConcurrentAuditEntry"("periodId", "templateId", "checkpointCode");

-- CreateIndex
CREATE UNIQUE INDEX "ConcurrentAuditEntry_tenantId_id_key" ON "ConcurrentAuditEntry"("tenantId", "id");

-- CreateIndex
CREATE INDEX "ConcurrentAuditEscalation_tenantId_idx" ON "ConcurrentAuditEscalation"("tenantId");

-- CreateIndex
CREATE INDEX "ConcurrentAuditEscalation_tenantId_escalatedAt_idx" ON "ConcurrentAuditEscalation"("tenantId", "escalatedAt");

-- CreateIndex
CREATE INDEX "ConcurrentAuditEscalation_entryId_idx" ON "ConcurrentAuditEscalation"("entryId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryLimitConfig_tenantId_key" ON "TreasuryLimitConfig"("tenantId");

-- CreateIndex
CREATE INDEX "TreasuryBalanceFigure_tenantId_idx" ON "TreasuryBalanceFigure"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryBalanceFigure_tenantId_asOfDate_key" ON "TreasuryBalanceFigure"("tenantId", "asOfDate");

-- CreateIndex
CREATE INDEX "ApprovedBroker_tenantId_idx" ON "ApprovedBroker"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovedBroker_tenantId_name_key" ON "ApprovedBroker"("tenantId", "name");

-- CreateIndex
CREATE INDEX "TreasuryDeal_tenantId_dealDate_idx" ON "TreasuryDeal"("tenantId", "dealDate");

-- CreateIndex
CREATE INDEX "TreasuryDeal_tenantId_brokerName_idx" ON "TreasuryDeal"("tenantId", "brokerName");

-- CreateIndex
CREATE INDEX "TreasuryReconciliation_tenantId_period_idx" ON "TreasuryReconciliation"("tenantId", "period");

-- CreateIndex
CREATE INDEX "TreasuryReconciliationLine_tenantId_idx" ON "TreasuryReconciliationLine"("tenantId");

-- CreateIndex
CREATE INDEX "TreasuryReconciliationLine_reconciliationId_idx" ON "TreasuryReconciliationLine"("reconciliationId");

-- CreateIndex
CREATE INDEX "TreasuryCertification_tenantId_idx" ON "TreasuryCertification"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TreasuryCertification_tenantId_period_key" ON "TreasuryCertification"("tenantId", "period");

-- CreateIndex
CREATE INDEX "TreasuryBreachNote_tenantId_area_idx" ON "TreasuryBreachNote"("tenantId", "area");

-- CreateIndex
CREATE INDEX "InterbankCounterparty_tenantId_idx" ON "InterbankCounterparty"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "InterbankCounterparty_tenantId_name_key" ON "InterbankCounterparty"("tenantId", "name");

-- CreateIndex
CREATE INDEX "InterbankExposure_tenantId_asOfDate_idx" ON "InterbankExposure"("tenantId", "asOfDate");

-- CreateIndex
CREATE INDEX "InterbankExposure_counterpartyId_idx" ON "InterbankExposure"("counterpartyId");

-- CreateIndex
CREATE INDEX "RegulatoryMetric_tenantId_idx" ON "RegulatoryMetric"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "RegulatoryMetric_tenantId_fiscalYear_quarter_metricKey_key" ON "RegulatoryMetric"("tenantId", "fiscalYear", "quarter", "metricKey");

-- CreateIndex
CREATE INDEX "HousekeepingThreshold_tenantId_idx" ON "HousekeepingThreshold"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "HousekeepingThreshold_tenantId_metricType_measure_key" ON "HousekeepingThreshold"("tenantId", "metricType", "measure");

-- CreateIndex
CREATE INDEX "CommitteeDecision_tenantId_idx" ON "CommitteeDecision"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CommitteeDecision_meetingId_sequence_key" ON "CommitteeDecision"("meetingId", "sequence");

-- CreateIndex
CREATE INDEX "CommitteeActionItem_tenantId_idx" ON "CommitteeActionItem"("tenantId");

-- CreateIndex
CREATE INDEX "CommitteeActionItem_meetingId_idx" ON "CommitteeActionItem"("meetingId");

-- CreateIndex
CREATE INDEX "CommitteeActionItem_tenantId_status_dueDate_idx" ON "CommitteeActionItem"("tenantId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "BoardReviewItem_tenantId_idx" ON "BoardReviewItem"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "BoardReviewItem_tenantId_code_key" ON "BoardReviewItem"("tenantId", "code");

-- CreateIndex
CREATE INDEX "BoardReviewCompletion_tenantId_idx" ON "BoardReviewCompletion"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "BoardReviewCompletion_reviewItemId_periodKey_key" ON "BoardReviewCompletion"("reviewItemId", "periodKey");

-- CreateIndex
CREATE INDEX "PolicyVersion_tenantId_idx" ON "PolicyVersion"("tenantId");

-- CreateIndex
CREATE INDEX "PolicyVersion_policyId_effectiveFrom_idx" ON "PolicyVersion"("policyId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyVersion_policyId_version_key" ON "PolicyVersion"("policyId", "version");

-- CreateIndex
CREATE INDEX "CaDataUpload_tenantId_idx" ON "CaDataUpload"("tenantId");

-- CreateIndex
CREATE INDEX "CaDataUpload_tenantId_domain_createdAt_idx" ON "CaDataUpload"("tenantId", "domain", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CaDataUpload_tenantId_id_key" ON "CaDataUpload"("tenantId", "id");

-- CreateIndex
CREATE INDEX "CaDataRow_tenantId_idx" ON "CaDataRow"("tenantId");

-- CreateIndex
CREATE INDEX "CaDataRow_uploadId_idx" ON "CaDataRow"("uploadId");

-- CreateIndex
CREATE INDEX "CaRule_tenantId_idx" ON "CaRule"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CaRule_tenantId_code_key" ON "CaRule"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CaRule_tenantId_id_key" ON "CaRule"("tenantId", "id");

-- CreateIndex
CREATE INDEX "CaRuleRun_tenantId_startedAt_idx" ON "CaRuleRun"("tenantId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CaRuleRun_tenantId_id_key" ON "CaRuleRun"("tenantId", "id");

-- CreateIndex
CREATE INDEX "DataException_tenantId_idx" ON "DataException"("tenantId");

-- CreateIndex
CREATE INDEX "DataException_tenantId_status_idx" ON "DataException"("tenantId", "status");

-- CreateIndex
CREATE INDEX "DataException_tenantId_detectedAt_idx" ON "DataException"("tenantId", "detectedAt");

-- CreateIndex
CREATE INDEX "DataException_tenantId_branchCode_idx" ON "DataException"("tenantId", "branchCode");

-- CreateIndex
CREATE UNIQUE INDEX "DataException_tenantId_ruleId_fingerprint_key" ON "DataException"("tenantId", "ruleId", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "DataException_tenantId_id_key" ON "DataException"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WorkProgramItem_engagementId_testProcedureId_key" ON "WorkProgramItem"("engagementId", "testProcedureId");

-- CreateIndex
CREATE INDEX "Issue_tenantId_status_idx" ON "Issue"("tenantId", "status");

-- CreateIndex
CREATE INDEX "Issue_observationId_idx" ON "Issue"("observationId");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_tenantId_issueCode_key" ON "Issue"("tenantId", "issueCode");

-- CreateIndex
CREATE INDEX "QaSelfAssessment_cycleId_idx" ON "QaSelfAssessment"("cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "QaSelfAssessment_cycleId_criterionCode_key" ON "QaSelfAssessment"("cycleId", "criterionCode");

-- CreateIndex
CREATE INDEX "RegulatoryObservation_tenantId_referenceNo_idx" ON "RegulatoryObservation"("tenantId", "referenceNo");

-- CreateIndex
CREATE UNIQUE INDEX "RegulatoryObservation_tenantId_source_referenceNo_paraNo_key" ON "RegulatoryObservation"("tenantId", "source", "referenceNo", "paraNo");

-- CreateIndex
CREATE INDEX "InvestmentRecord_tenantId_period_idx" ON "InvestmentRecord"("tenantId", "period");

-- CreateIndex
CREATE INDEX "VendorRiskAssessment_applicationId_idx" ON "VendorRiskAssessment"("applicationId");

-- CreateIndex
CREATE INDEX "IsAuditChecklist_applicationId_idx" ON "IsAuditChecklist"("applicationId");

-- AddForeignKey
ALTER TABLE "RiskRegister" ADD CONSTRAINT "RiskRegister_riskOwnerId_fkey" FOREIGN KEY ("riskOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlan" ADD CONSTRAINT "ActionPlan_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QaSelfAssessment" ADD CONSTRAINT "QaSelfAssessment_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "QaAssessmentCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyDocument" ADD CONSTRAINT "PolicyDocument_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsAuditChecklist" ADD CONSTRAINT "IsAuditChecklist_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "ApplicationInventory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlanMilestone" ADD CONSTRAINT "ActionPlanMilestone_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActionPlanMilestone" ADD CONSTRAINT "ActionPlanMilestone_actionPlanId_fkey" FOREIGN KEY ("actionPlanId") REFERENCES "ActionPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryParaAction" ADD CONSTRAINT "RegulatoryParaAction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryParaAction" ADD CONSTRAINT "RegulatoryParaAction_regulatoryObservationId_fkey" FOREIGN KEY ("regulatoryObservationId") REFERENCES "RegulatoryObservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryParaAction" ADD CONSTRAINT "RegulatoryParaAction_ownerBranchId_fkey" FOREIGN KEY ("ownerBranchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryParaAction" ADD CONSTRAINT "RegulatoryParaAction_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryParaAction" ADD CONSTRAINT "RegulatoryParaAction_linkedObservationId_fkey" FOREIGN KEY ("linkedObservationId") REFERENCES "Observation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryParaAction" ADD CONSTRAINT "RegulatoryParaAction_linkedComplianceItemId_fkey" FOREIGN KEY ("linkedComplianceItemId") REFERENCES "ComplianceItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryAtrEvent" ADD CONSTRAINT "RegulatoryAtrEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryAtrEvent" ADD CONSTRAINT "RegulatoryAtrEvent_regulatoryObservationId_fkey" FOREIGN KEY ("regulatoryObservationId") REFERENCES "RegulatoryObservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsDrDrill" ADD CONSTRAINT "IsDrDrill_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsDrDrill" ADD CONSTRAINT "IsDrDrill_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "ApplicationInventory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracImport" ADD CONSTRAINT "IracImport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracLoanRecord" ADD CONSTRAINT "IracLoanRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracLoanRecord" ADD CONSTRAINT "IracLoanRecord_importId_fkey" FOREIGN KEY ("importId") REFERENCES "IracImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracLoanRecord" ADD CONSTRAINT "IracLoanRecord_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracRun" ADD CONSTRAINT "IracRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracRun" ADD CONSTRAINT "IracRun_importId_fkey" FOREIGN KEY ("importId") REFERENCES "IracImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracPosition" ADD CONSTRAINT "IracPosition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracPosition" ADD CONSTRAINT "IracPosition_runId_fkey" FOREIGN KEY ("runId") REFERENCES "IracRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracPosition" ADD CONSTRAINT "IracPosition_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "IracLoanRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracException" ADD CONSTRAINT "IracException_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracException" ADD CONSTRAINT "IracException_runId_fkey" FOREIGN KEY ("runId") REFERENCES "IracRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IracException" ADD CONSTRAINT "IracException_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "IracPosition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditUniverseCoverage" ADD CONSTRAINT "AuditUniverseCoverage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditUniverseCoverage" ADD CONSTRAINT "AuditUniverseCoverage_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "AuditUniverseEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QaAssessmentCycle" ADD CONSTRAINT "QaAssessmentCycle_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QaImprovementAction" ADD CONSTRAINT "QaImprovementAction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QaImprovementAction" ADD CONSTRAINT "QaImprovementAction_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "QaAssessmentCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QaImprovementAction" ADD CONSTRAINT "QaImprovementAction_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "QaSelfAssessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditAssignment" ADD CONSTRAINT "ConcurrentAuditAssignment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditAssignment" ADD CONSTRAINT "ConcurrentAuditAssignment_auditorId_fkey" FOREIGN KEY ("auditorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditAssignment" ADD CONSTRAINT "ConcurrentAuditAssignment_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditPeriod" ADD CONSTRAINT "ConcurrentAuditPeriod_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditPeriod" ADD CONSTRAINT "ConcurrentAuditPeriod_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "ConcurrentAuditAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditEntry" ADD CONSTRAINT "ConcurrentAuditEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditEntry" ADD CONSTRAINT "ConcurrentAuditEntry_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "ConcurrentAuditPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditEntry" ADD CONSTRAINT "ConcurrentAuditEntry_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ConcurrentAuditTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditEntry" ADD CONSTRAINT "ConcurrentAuditEntry_linkedObservationId_fkey" FOREIGN KEY ("linkedObservationId") REFERENCES "Observation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditEscalation" ADD CONSTRAINT "ConcurrentAuditEscalation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConcurrentAuditEscalation" ADD CONSTRAINT "ConcurrentAuditEscalation_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "ConcurrentAuditEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryLimitConfig" ADD CONSTRAINT "TreasuryLimitConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryBalanceFigure" ADD CONSTRAINT "TreasuryBalanceFigure_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovedBroker" ADD CONSTRAINT "ApprovedBroker_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryDeal" ADD CONSTRAINT "TreasuryDeal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryReconciliation" ADD CONSTRAINT "TreasuryReconciliation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryReconciliationLine" ADD CONSTRAINT "TreasuryReconciliationLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryReconciliationLine" ADD CONSTRAINT "TreasuryReconciliationLine_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "TreasuryReconciliation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryCertification" ADD CONSTRAINT "TreasuryCertification_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreasuryBreachNote" ADD CONSTRAINT "TreasuryBreachNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterbankCounterparty" ADD CONSTRAINT "InterbankCounterparty_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterbankExposure" ADD CONSTRAINT "InterbankExposure_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterbankExposure" ADD CONSTRAINT "InterbankExposure_counterpartyId_fkey" FOREIGN KEY ("counterpartyId") REFERENCES "InterbankCounterparty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryMetric" ADD CONSTRAINT "RegulatoryMetric_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HousekeepingThreshold" ADD CONSTRAINT "HousekeepingThreshold_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeDecision" ADD CONSTRAINT "CommitteeDecision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeDecision" ADD CONSTRAINT "CommitteeDecision_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "CommitteeMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeActionItem" ADD CONSTRAINT "CommitteeActionItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeActionItem" ADD CONSTRAINT "CommitteeActionItem_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "CommitteeMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeActionItem" ADD CONSTRAINT "CommitteeActionItem_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "CommitteeDecision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeActionItem" ADD CONSTRAINT "CommitteeActionItem_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardReviewItem" ADD CONSTRAINT "BoardReviewItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardReviewItem" ADD CONSTRAINT "BoardReviewItem_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "Committee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardReviewCompletion" ADD CONSTRAINT "BoardReviewCompletion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardReviewCompletion" ADD CONSTRAINT "BoardReviewCompletion_reviewItemId_fkey" FOREIGN KEY ("reviewItemId") REFERENCES "BoardReviewItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardReviewCompletion" ADD CONSTRAINT "BoardReviewCompletion_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "CommitteeMeeting"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "PolicyDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaDataUpload" ADD CONSTRAINT "CaDataUpload_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaDataRow" ADD CONSTRAINT "CaDataRow_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaDataRow" ADD CONSTRAINT "CaDataRow_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "CaDataUpload"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaRule" ADD CONSTRAINT "CaRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaRuleRun" ADD CONSTRAINT "CaRuleRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataException" ADD CONSTRAINT "DataException_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataException" ADD CONSTRAINT "DataException_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "CaRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

