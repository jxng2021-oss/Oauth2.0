/*
  Warnings:

  - You are about to drop the column `clientId` on the `clients` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "clients_clientId_key";

-- AlterTable
ALTER TABLE "clients" DROP COLUMN "clientId";
