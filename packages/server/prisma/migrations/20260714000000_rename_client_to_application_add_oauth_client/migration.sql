-- CreateEnum
CREATE TYPE "GrantType" AS ENUM ('AUTHORIZATION_CODE', 'REFRESH_TOKEN', 'CLIENT_CREDENTIALS', 'DEVICE_CODE');

-- CreateEnum
CREATE TYPE "ResponseType" AS ENUM ('CODE');

-- CreateEnum
CREATE TYPE "TokenEndpointAuthMethod" AS ENUM ('CLIENT_SECRET_BASIC', 'CLIENT_SECRET_POST', 'NONE');

-- AlterEnum
BEGIN;
CREATE TYPE "AuditAction_new" AS ENUM ('LOGIN', 'FAILED_LOGIN', 'TOKEN_ISSUED', 'TOKEN_REFRESHED', 'TOKEN_REVOKED', 'TOKEN_REUSE_DETECTED', 'SESSION_REVOKED', 'AUTH_CODE_GENERATED', 'CONSENT_GRANTED', 'CONSENT_REVOKED', 'CONSENT_SUSPENDED', 'CONSENT_UNSUSPENDED', 'CONSENT_DELETED', 'MFA_SETUP', 'MFA_ENABLED', 'MFA_DISABLED', 'MFA_VERIFIED', 'MFA_FAILED', 'APPLICATION_CREATED', 'APPLICATION_UPDATED', 'APPLICATION_DELETED', 'OAUTH_CLIENT_CREATED', 'OAUTH_CLIENT_UPDATED', 'OAUTH_CLIENT_DELETED', 'OAUTH_CLIENT_SECRET_ROTATED', 'WEBHOOK_CREATED', 'WEBHOOK_UPDATED', 'WEBHOOK_DELETED', 'API_KEY_CREATED', 'API_KEY_REVOKED', 'PASSWORD_CHANGED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED', 'SIGNING_KEY_ROTATED', 'RATE_LIMIT_EXCEEDED', 'ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED');
ALTER TABLE "audit_logs" ALTER COLUMN "action" TYPE "AuditAction_new" USING ("action"::text::"AuditAction_new");
ALTER TYPE "AuditAction" RENAME TO "AuditAction_old";
ALTER TYPE "AuditAction_new" RENAME TO "AuditAction";
DROP TYPE "public"."AuditAction_old";
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "AuditResourceType_new" AS ENUM ('APPLICATION', 'OAUTH_CLIENT', 'WEBHOOK', 'API_KEY', 'SIGNING_KEY', 'ORGANISATION', 'SESSION');
ALTER TABLE "audit_logs" ALTER COLUMN "resource_type" TYPE "AuditResourceType_new" USING ("resource_type"::text::"AuditResourceType_new");
ALTER TYPE "AuditResourceType" RENAME TO "AuditResourceType_old";
ALTER TYPE "AuditResourceType_new" RENAME TO "AuditResourceType";
DROP TYPE "public"."AuditResourceType_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "access_tokens" DROP CONSTRAINT "access_tokens_client_id_fkey";

-- DropForeignKey
ALTER TABLE "api_keys" DROP CONSTRAINT "api_keys_client_id_fkey";

-- DropForeignKey
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_client_id_fkey";

-- DropForeignKey
ALTER TABLE "authorization_codes" DROP CONSTRAINT "authorization_codes_client_id_fkey";

-- DropForeignKey
ALTER TABLE "client_oauth_providers" DROP CONSTRAINT "client_oauth_providers_client_id_fkey";

-- DropForeignKey
ALTER TABLE "client_redirect_uris" DROP CONSTRAINT "client_redirect_uris_client_id_fkey";

-- DropForeignKey
ALTER TABLE "clients" DROP CONSTRAINT "clients_owner_id_fkey";

-- DropForeignKey
ALTER TABLE "clients" DROP CONSTRAINT "clients_workspace_id_fkey";

-- DropForeignKey
ALTER TABLE "refresh_tokens" DROP CONSTRAINT "refresh_tokens_client_id_fkey";

-- DropForeignKey
ALTER TABLE "signing_keys" DROP CONSTRAINT "signing_keys_client_id_fkey";

-- DropForeignKey
ALTER TABLE "user_consents" DROP CONSTRAINT "user_consents_client_id_fkey";

-- DropForeignKey
ALTER TABLE "webhook_subscriptions" DROP CONSTRAINT "webhook_subscriptions_client_id_fkey";

-- DropIndex
DROP INDEX "api_keys_client_id_idx";

-- DropIndex
DROP INDEX "audit_logs_client_id_idx";

-- DropIndex
DROP INDEX "signing_keys_client_id_isActive_idx";

-- DropIndex
DROP INDEX "user_consents_client_id_idx";

-- DropIndex
DROP INDEX "user_consents_user_id_client_id_key";

-- DropIndex
DROP INDEX "webhook_subscriptions_client_id_idx";

-- AlterTable
ALTER TABLE "access_tokens" DROP COLUMN "client_id",
ADD COLUMN     "oauth_client_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "api_keys" DROP COLUMN "client_id",
ADD COLUMN     "oauth_client_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "audit_logs" DROP COLUMN "client_id",
ADD COLUMN     "application_id" UUID,
ADD COLUMN     "oauth_client_id" TEXT;

-- AlterTable
ALTER TABLE "authorization_codes" DROP COLUMN "client_id",
ADD COLUMN     "oauth_client_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "refresh_tokens" DROP COLUMN "client_id",
ADD COLUMN     "oauth_client_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "signing_keys" DROP COLUMN "client_id",
ADD COLUMN     "oauth_client_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "user_consents" DROP COLUMN "client_id",
ADD COLUMN     "oauth_client_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "webhook_subscriptions" DROP COLUMN "client_id",
ADD COLUMN     "oauth_client_id" TEXT NOT NULL;

-- DropTable
DROP TABLE "client_oauth_providers";

-- DropTable
DROP TABLE "client_redirect_uris";

-- DropTable
DROP TABLE "clients";

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "logoUri" TEXT,
    "websiteUri" TEXT,
    "signInMethods" TEXT NOT NULL DEFAULT 'email',
    "appearance" TEXT NOT NULL DEFAULT 'light',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deactivated_at" TIMESTAMP(3),
    "owner_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oauth_clients" (
    "id" TEXT NOT NULL,
    "application_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "client_id" TEXT NOT NULL,
    "client_secret_hash" TEXT,
    "client_type" "ClientType" NOT NULL,
    "allowed_scopes" TEXT NOT NULL,
    "grant_types" "GrantType"[],
    "response_types" "ResponseType"[],
    "token_endpoint_auth_method" "TokenEndpointAuthMethod" NOT NULL,
    "pkce_required" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "oauth_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_oauth_providers" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_client_id" TEXT NOT NULL,
    "provider_client_secret_enc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_oauth_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "redirect_uris" (
    "id" UUID NOT NULL,
    "oauth_client_id" TEXT NOT NULL,
    "redirect_uri" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "redirect_uris_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "applications_workspace_id_idx" ON "applications"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_clients_client_id_key" ON "oauth_clients"("client_id");

-- CreateIndex
CREATE INDEX "oauth_clients_application_id_idx" ON "oauth_clients"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_oauth_providers_application_id_provider_key" ON "application_oauth_providers"("application_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "redirect_uris_oauth_client_id_redirect_uri_key" ON "redirect_uris"("oauth_client_id", "redirect_uri");

-- CreateIndex
CREATE INDEX "api_keys_oauth_client_id_idx" ON "api_keys"("oauth_client_id");

-- CreateIndex
CREATE INDEX "audit_logs_application_id_idx" ON "audit_logs"("application_id");

-- CreateIndex
CREATE INDEX "audit_logs_oauth_client_id_idx" ON "audit_logs"("oauth_client_id");

-- CreateIndex
CREATE INDEX "signing_keys_oauth_client_id_isActive_idx" ON "signing_keys"("oauth_client_id", "isActive");

-- CreateIndex
CREATE INDEX "user_consents_oauth_client_id_idx" ON "user_consents"("oauth_client_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_consents_user_id_oauth_client_id_key" ON "user_consents"("user_id", "oauth_client_id");

-- CreateIndex
CREATE INDEX "webhook_subscriptions_oauth_client_id_idx" ON "webhook_subscriptions"("oauth_client_id");

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oauth_clients" ADD CONSTRAINT "oauth_clients_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_oauth_providers" ADD CONSTRAINT "application_oauth_providers_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redirect_uris" ADD CONSTRAINT "redirect_uris_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authorization_codes" ADD CONSTRAINT "authorization_codes_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_tokens" ADD CONSTRAINT "access_tokens_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_consents" ADD CONSTRAINT "user_consents_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signing_keys" ADD CONSTRAINT "signing_keys_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_subscriptions" ADD CONSTRAINT "webhook_subscriptions_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_oauth_client_id_fkey" FOREIGN KEY ("oauth_client_id") REFERENCES "oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

