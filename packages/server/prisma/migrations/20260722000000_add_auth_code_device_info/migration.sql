-- AlterTable
ALTER TABLE "authorization_codes" ADD COLUMN     "ip_address" TEXT,
ADD COLUMN     "user_agent" TEXT;
