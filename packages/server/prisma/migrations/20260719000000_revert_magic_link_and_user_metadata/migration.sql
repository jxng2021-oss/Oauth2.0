-- DropForeignKey
-- Guarded with IF EXISTS: this migration was originally generated against a dev database
-- that had `magic_link_tokens` created outside of migration history (no CREATE TABLE for it
-- exists anywhere in this repo's migrations). That makes it a no-op on a from-scratch replay
-- (`prisma migrate reset`/`migrate dev` on an empty database) while remaining correct on any
-- database that genuinely still has the table/column from before this migration first ran.
ALTER TABLE IF EXISTS "magic_link_tokens" DROP CONSTRAINT IF EXISTS "magic_link_tokens_oauth_client_id_fkey";

-- DropForeignKey
ALTER TABLE IF EXISTS "magic_link_tokens" DROP CONSTRAINT IF EXISTS "magic_link_tokens_user_id_fkey";

-- AlterTable
ALTER TABLE "users" DROP COLUMN IF EXISTS "metadata";

-- DropTable
DROP TABLE IF EXISTS "magic_link_tokens";
