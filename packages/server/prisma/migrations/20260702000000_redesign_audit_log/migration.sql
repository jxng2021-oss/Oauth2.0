-- CreateEnum
CREATE TYPE "AuditCategory" AS ENUM ('ACCOUNT', 'CONSOLE', 'ORGANISATION');

-- CreateEnum
CREATE TYPE "AuditSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AuditStatus" AS ENUM ('SUCCESS', 'FAILURE', 'PENDING');

-- CreateEnum
CREATE TYPE "AuditResourceType" AS ENUM ('CLIENT', 'WEBHOOK', 'API_KEY', 'SIGNING_KEY', 'ORGANISATION');

-- AlterEnum
BEGIN;
CREATE TYPE "AuditAction_new" AS ENUM ('LOGIN', 'FAILED_LOGIN', 'TOKEN_ISSUED', 'TOKEN_REFRESHED', 'TOKEN_REVOKED', 'TOKEN_REUSE_DETECTED', 'AUTH_CODE_GENERATED', 'CONSENT_GRANTED', 'CONSENT_REVOKED', 'MFA_SETUP', 'MFA_ENABLED', 'MFA_DISABLED', 'MFA_VERIFIED', 'MFA_FAILED', 'CLIENT_CREATED', 'CLIENT_UPDATED', 'CLIENT_DELETED', 'CLIENT_SECRET_ROTATED', 'WEBHOOK_CREATED', 'WEBHOOK_UPDATED', 'WEBHOOK_DELETED', 'PASSWORD_CHANGED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED', 'SIGNING_KEY_ROTATED', 'RATE_LIMIT_EXCEEDED', 'ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED');
ALTER TABLE "audit_logs" ALTER COLUMN "action" TYPE "AuditAction_new" USING ("action"::text::"AuditAction_new");
ALTER TYPE "AuditAction" RENAME TO "AuditAction_old";
ALTER TYPE "AuditAction_new" RENAME TO "AuditAction";
DROP TYPE "public"."AuditAction_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_user_id_fkey";

-- DropIndex
DROP INDEX "audit_logs_user_id_idx";

-- AlterTable
ALTER TABLE "audit_logs" DROP COLUMN "details",
DROP COLUMN "user_id",
ADD COLUMN     "actor_id" UUID,
ADD COLUMN     "category" "AuditCategory" NOT NULL,
ADD COLUMN     "correlation_id" TEXT,
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "resource_id" TEXT,
ADD COLUMN     "resource_type" "AuditResourceType",
ADD COLUMN     "severity" "AuditSeverity" NOT NULL DEFAULT 'INFO',
ADD COLUMN     "target_user_id" UUID,
DROP COLUMN "status",
ADD COLUMN     "status" "AuditStatus" NOT NULL;

-- AlterTable
ALTER TABLE "authorization_codes" ADD COLUMN     "correlation_id" TEXT;

-- CreateTable
CREATE TABLE "organisations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "owner_id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organisations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "organisations_owner_id_idx" ON "organisations"("owner_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "audit_logs_target_user_id_idx" ON "audit_logs"("target_user_id");

-- CreateIndex
CREATE INDEX "audit_logs_category_idx" ON "audit_logs"("category");

-- CreateIndex
CREATE INDEX "audit_logs_severity_idx" ON "audit_logs"("severity");

-- CreateIndex
CREATE INDEX "audit_logs_status_idx" ON "audit_logs"("status");

-- CreateIndex
CREATE INDEX "audit_logs_correlation_id_idx" ON "audit_logs"("correlation_id");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organisations" ADD CONSTRAINT "organisations_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
