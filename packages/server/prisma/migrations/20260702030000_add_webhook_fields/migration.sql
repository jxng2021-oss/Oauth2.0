-- AlterTable
ALTER TABLE "webhook_subscriptions" ADD COLUMN     "description" TEXT,
ADD COLUMN     "last_delivery_at" TIMESTAMP(3),
ADD COLUMN     "last_response_status" INTEGER,
ADD COLUMN     "name" TEXT NOT NULL DEFAULT 'Untitled webhook';

