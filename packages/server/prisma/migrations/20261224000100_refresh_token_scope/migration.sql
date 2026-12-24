-- Store the granted scope on each refresh token so a refresh cannot widen access: tokens issued
-- from a refresh used to carry the client's full allowedScopes instead of what the user consented
-- to. Nullable with no default: adding it only changes catalog metadata (no table rewrite), and
-- existing rows (NULL) keep the previous behaviour until they expire.

-- Fail fast instead of queueing behind long-running transactions while waiting for the lock.
SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "scope" TEXT;
