-- CreateEnum
CREATE TYPE "AnnualPlanStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'BOARD_APPROVED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "RequisitionStatus" AS ENUM ('DRAFT', 'SENT', 'CLOSED');

-- CreateEnum
CREATE TYPE "RequisitionItemStatus" AS ENUM ('REQUESTED', 'SUBMITTED', 'NOT_AVAILABLE', 'ACCEPTED', 'RETURNED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'REQUISITION_SENT';
ALTER TYPE "NotificationType" ADD VALUE 'BM_BATCH_OVERDUE';

-- AlterEnum
ALTER TYPE "UploadPurpose" ADD VALUE 'REQUISITION_ITEM';

-- AlterTable
ALTER TABLE "Evidence" ADD COLUMN     "requisitionItemId" UUID;

-- AlterTable
ALTER TABLE "AuditPlan" ADD COLUMN     "annualPlanId" UUID;

-- CreateTable
CREATE TABLE "AnnualAuditPlan" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "AnnualPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "boardResolutionRef" TEXT,
    "boardApprovedAt" DATE,
    "boardRecordedById" UUID,
    "snapshot" JSONB,
    "supersedesId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnnualAuditPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataRequisition" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "engagementId" UUID NOT NULL,
    "status" "RequisitionStatus" NOT NULL DEFAULT 'DRAFT',
    "dueDate" DATE NOT NULL,
    "sentById" UUID,
    "sentAt" TIMESTAMP(3),
    "closedById" UUID,
    "closedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataRequisition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataRequisitionItem" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "requisitionId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "RequisitionItemStatus" NOT NULL DEFAULT 'REQUESTED',
    "branchRemark" TEXT,
    "respondedById" UUID,
    "respondedAt" TIMESTAMP(3),
    "reviewRemark" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataRequisitionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InAppNotification" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "href" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InAppNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AnnualAuditPlan_supersedesId_key" ON "AnnualAuditPlan"("supersedesId");

-- CreateIndex
CREATE INDEX "AnnualAuditPlan_tenantId_idx" ON "AnnualAuditPlan"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "AnnualAuditPlan_tenantId_fiscalYear_version_key" ON "AnnualAuditPlan"("tenantId", "fiscalYear", "version");

-- CreateIndex
CREATE UNIQUE INDEX "AnnualAuditPlan_tenantId_id_key" ON "AnnualAuditPlan"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DataRequisition_engagementId_key" ON "DataRequisition"("engagementId");

-- CreateIndex
CREATE INDEX "DataRequisition_tenantId_idx" ON "DataRequisition"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "DataRequisition_tenantId_id_key" ON "DataRequisition"("tenantId", "id");

-- CreateIndex
CREATE INDEX "DataRequisitionItem_tenantId_idx" ON "DataRequisitionItem"("tenantId");

-- CreateIndex
CREATE INDEX "DataRequisitionItem_requisitionId_idx" ON "DataRequisitionItem"("requisitionId");

-- CreateIndex
CREATE INDEX "InAppNotification_tenantId_idx" ON "InAppNotification"("tenantId");

-- CreateIndex
CREATE INDEX "InAppNotification_recipientId_readAt_createdAt_idx" ON "InAppNotification"("recipientId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "Evidence_requisitionItemId_idx" ON "Evidence"("requisitionItemId");

-- CreateIndex
CREATE INDEX "AuditPlan_annualPlanId_idx" ON "AuditPlan"("annualPlanId");

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_requisitionItemId_fkey" FOREIGN KEY ("requisitionItemId") REFERENCES "DataRequisitionItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditPlan" ADD CONSTRAINT "AuditPlan_annualPlanId_fkey" FOREIGN KEY ("annualPlanId") REFERENCES "AnnualAuditPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnualAuditPlan" ADD CONSTRAINT "AnnualAuditPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnualAuditPlan" ADD CONSTRAINT "AnnualAuditPlan_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "AnnualAuditPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequisition" ADD CONSTRAINT "DataRequisition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequisition" ADD CONSTRAINT "DataRequisition_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "AuditEngagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequisitionItem" ADD CONSTRAINT "DataRequisitionItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequisitionItem" ADD CONSTRAINT "DataRequisitionItem_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "DataRequisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InAppNotification" ADD CONSTRAINT "InAppNotification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

