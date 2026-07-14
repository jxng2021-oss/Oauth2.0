-- Application-level MFA & Passkeys enforcement: developers can now choose Optional or Required
-- for each feature (on top of the existing enable/disable flags), and AuthCore remembers when a
-- user skips an Optional enrollment prompt so it doesn't nag them again. Credentials themselves
-- stay exactly where they already live (shared per-User) — only the enrollment/verification
-- requirement is per-Application.

-- CreateEnum
CREATE TYPE "SecurityPolicyMode" AS ENUM ('OPTIONAL', 'REQUIRED');

-- CreateEnum
CREATE TYPE "SecurityFeature" AS ENUM ('MFA', 'PASSKEY');

-- AlterTable
ALTER TABLE "applications" ADD COLUMN "mfa_policy" "SecurityPolicyMode" NOT NULL DEFAULT 'OPTIONAL';
ALTER TABLE "applications" ADD COLUMN "passkeys_policy" "SecurityPolicyMode" NOT NULL DEFAULT 'OPTIONAL';

-- CreateTable
CREATE TABLE "user_security_prompt_dismissals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "feature" "SecurityFeature" NOT NULL,
    "dismissed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_security_prompt_dismissals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_security_prompt_dismissals_user_id_application_id_feature_key" ON "user_security_prompt_dismissals"("user_id", "application_id", "feature");

-- CreateIndex
CREATE INDEX "user_security_prompt_dismissals_user_id_idx" ON "user_security_prompt_dismissals"("user_id");

-- CreateIndex
CREATE INDEX "user_security_prompt_dismissals_application_id_idx" ON "user_security_prompt_dismissals"("application_id");

-- AddForeignKey
ALTER TABLE "user_security_prompt_dismissals" ADD CONSTRAINT "user_security_prompt_dismissals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_security_prompt_dismissals" ADD CONSTRAINT "user_security_prompt_dismissals_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'MFA_ENROLLMENT_REQUIRED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'PASSKEY_ENROLLMENT_REQUIRED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'PASSKEY_VERIFIED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'PASSKEY_FAILED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'SECURITY_ENROLLMENT_SKIPPED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'APPLICATION_SECURITY_POLICY_UPDATED';
