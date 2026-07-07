-- AlterTable
ALTER TABLE "public"."users" ADD COLUMN IF NOT EXISTS "onboarding_completed_at" TIMESTAMP(3);
