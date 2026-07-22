-- AlterTable
ALTER TABLE "users" ADD COLUMN "failed_login_ips" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
