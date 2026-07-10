-- DropForeignKey
ALTER TABLE "magic_link_tokens" DROP CONSTRAINT "magic_link_tokens_oauth_client_id_fkey";

-- DropForeignKey
ALTER TABLE "magic_link_tokens" DROP CONSTRAINT "magic_link_tokens_user_id_fkey";

-- AlterTable
ALTER TABLE "users" DROP COLUMN "metadata";

-- DropTable
DROP TABLE "magic_link_tokens";
