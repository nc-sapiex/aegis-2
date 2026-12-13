-- RAM risk matrix and trend. Additive only: approved assessments and branch
-- ratings stay as they are until the next approval.

-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "ramRating" TEXT,
ADD COLUMN     "ramRiskIncreasing" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "RamAssessment" ADD COLUMN     "businessRiskLevel" TEXT,
ADD COLUMN     "businessRiskScore" DECIMAL(5,2),
ADD COLUMN     "businessRiskTrend" TEXT,
ADD COLUMN     "controlRiskLevel" TEXT,
ADD COLUMN     "controlRiskScore" DECIMAL(5,2),
ADD COLUMN     "controlRiskTrend" TEXT,
ADD COLUMN     "rawControlRiskScore" DECIMAL(5,2),
ADD COLUMN     "trendComparedToYear" TEXT;
