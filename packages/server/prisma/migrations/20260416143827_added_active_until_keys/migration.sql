-- AlterTable
ALTER TABLE "signing_keys" ADD COLUMN     "activeUntil" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "signing_keys_activeUntil_idx" ON "signing_keys"("activeUntil");
