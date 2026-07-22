-- AlterEnum
ALTER TYPE "AdminAuditEvent" ADD VALUE 'SIGNING_KEY_REVOKED';

-- AlterTable
ALTER TABLE "signing_keys" ADD COLUMN "is_revoked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "signing_keys" ADD COLUMN "revoked_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "signing_keys_is_revoked_idx" ON "signing_keys"("is_revoked");
