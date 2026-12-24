-- Migration 20260726000000 created this unique index with a 66-character name, which Postgres
-- silently truncated to 63 characters. Prisma derives a different 63-character name for the same
-- @@unique, so schema.prisma and the database disagreed ("schema drift" in CI).
-- Renaming an index only changes catalog metadata: no data is touched and no table is rewritten.

-- Fail fast instead of queueing behind long-running transactions while waiting for the lock.
SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- RenameIndex
-- Nothing references this index by name (the app reaches it only through Prisma's @@unique),
-- so renaming it cannot break a client.
-- squawk-ignore renaming-object
ALTER INDEX "user_security_prompt_dismissals_user_id_application_id_feature_" RENAME TO "user_security_prompt_dismissals_user_id_application_id_feat_key";
