-- AlterTable
ALTER TABLE "AuditModule" ADD COLUMN     "replaces" TEXT[] DEFAULT ARRAY[]::TEXT[];
