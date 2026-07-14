-- Application ↔ OAuthClient split: an Application can now have multiple OAuthClients
-- (Web, iOS, Android, ...). See instructions.md / the "split Application <-> OAuth Client"
-- plan for the full rationale.

-- AlterTable: Application gets a real passkeys policy flag, mirroring mfaEnabled.
ALTER TABLE "applications" ADD COLUMN "passkeys_enabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: OAuthClient gets a platform label and its own token lifetime/rotation settings.
ALTER TABLE "oauth_clients" ADD COLUMN "platform" TEXT NOT NULL DEFAULT 'web';
ALTER TABLE "oauth_clients" ADD COLUMN "access_token_lifetime_seconds" INTEGER;
ALTER TABLE "oauth_clients" ADD COLUMN "refresh_token_lifetime_seconds" INTEGER;
ALTER TABLE "oauth_clients" ADD COLUMN "refresh_rotation_enabled" BOOLEAN NOT NULL DEFAULT true;

-- Consent moves from per-OAuthClient to per-Application: approving "Apple" once now covers
-- every OAuth client under it. Add the new column, backfill it from each row's current
-- oauth_client_id (safe today because every OAuthClient still belongs to exactly one
-- Application), then drop the old column/constraint/indexes and add the new ones.

-- AlterTable
ALTER TABLE "user_consents" ADD COLUMN "application_id" UUID;

-- Backfill
UPDATE "user_consents" uc
SET "application_id" = oc."application_id"
FROM "oauth_clients" oc
WHERE uc."oauth_client_id" = oc."id";

-- Make it required now that every row has been backfilled.
ALTER TABLE "user_consents" ALTER COLUMN "application_id" SET NOT NULL;

-- DropForeignKey
ALTER TABLE "user_consents" DROP CONSTRAINT "user_consents_oauth_client_id_fkey";

-- DropIndex
DROP INDEX "user_consents_oauth_client_id_idx";
DROP INDEX "user_consents_user_id_oauth_client_id_key";

-- AlterTable
ALTER TABLE "user_consents" DROP COLUMN "oauth_client_id";

-- CreateIndex
CREATE INDEX "user_consents_application_id_idx" ON "user_consents"("application_id");
CREATE UNIQUE INDEX "user_consents_user_id_application_id_key" ON "user_consents"("user_id", "application_id");

-- AddForeignKey
ALTER TABLE "user_consents" ADD CONSTRAINT "user_consents_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
