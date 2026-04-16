/*
  Warnings:

  - The `device_info` column on the `user_sessions` table would be dropped and recreated. This will lead to data loss if there is data in the column.

*/
-- AlterTable
ALTER TABLE "user_sessions" DROP COLUMN "device_info",
ADD COLUMN     "device_info" JSONB;
