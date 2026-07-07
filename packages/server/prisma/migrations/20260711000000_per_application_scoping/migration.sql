-- Signing keys, webhooks, and API keys move from workspace-scoped to
-- application(client)-scoped. There is no meaningful way to backfill a clientId for
-- existing rows (a workspace-level webhook/API key/signing key doesn't belong to any
-- one application), so this is a deliberate, confirmed data reset of these three
-- tables only — every other table is untouched.
TRUNCATE TABLE "signing_keys", "webhook_subscriptions", "api_keys";

-- DropForeignKey
ALTER TABLE "api_keys" DROP CONSTRAINT "api_keys_workspace_id_fkey";

-- DropForeignKey
ALTER TABLE "webhook_subscriptions" DROP CONSTRAINT "webhook_subscriptions_workspace_id_fkey";

-- DropIndex
DROP INDEX "api_keys_workspace_id_idx";

-- DropIndex
DROP INDEX "webhook_subscriptions_workspace_id_idx";

-- AlterTable
ALTER TABLE "api_keys" DROP COLUMN "workspace_id",
ADD COLUMN     "client_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "signing_keys" ADD COLUMN     "client_id" UUID NOT NULL;

-- AlterTable
ALTER TABLE "webhook_subscriptions" DROP COLUMN "workspace_id",
ADD COLUMN     "client_id" UUID NOT NULL;

-- CreateIndex
CREATE INDEX "api_keys_client_id_idx" ON "api_keys"("client_id");

-- CreateIndex
CREATE INDEX "signing_keys_client_id_isActive_idx" ON "signing_keys"("client_id", "isActive");

-- CreateIndex
CREATE INDEX "webhook_subscriptions_client_id_idx" ON "webhook_subscriptions"("client_id");

-- AddForeignKey
ALTER TABLE "signing_keys" ADD CONSTRAINT "signing_keys_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_subscriptions" ADD CONSTRAINT "webhook_subscriptions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
