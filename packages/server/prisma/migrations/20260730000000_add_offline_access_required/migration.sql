-- AlterTable
ALTER TABLE "oauth_clients" ADD COLUMN "offline_access_required" BOOLEAN NOT NULL DEFAULT false;
