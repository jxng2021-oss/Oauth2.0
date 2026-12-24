-- Per-client PKCE policy. oauth_clients.pkce_required (default true) already exists; it is now
-- enforced. PKCE stays mandatory for every PUBLIC client and by default for CONFIDENTIAL ones; an
-- internal admin may turn it off for a specific confidential client (with a recorded reason), in
-- which case that client's authorization requests may omit code_challenge and rely on the OIDC
-- nonce instead (RFC 9700 section 2.1.1). Such codes are stored with a NULL code_challenge.
--
-- Both statements only change catalog metadata: dropping NOT NULL does not scan or rewrite the
-- table, and adding an enum value does not touch existing rows.

-- Fail fast instead of queueing behind long-running transactions while waiting for the lock.
SET lock_timeout = '5s';
SET statement_timeout = '30s';

BEGIN;

-- AlterTable
-- Only this server reads the column. During a rolling deploy, an old instance that meets a NULL
-- challenge fails closed (its PKCE comparison cannot match, so the code is refused).
-- squawk-ignore ban-drop-not-null
ALTER TABLE "authorization_codes" ALTER COLUMN "code_challenge" DROP NOT NULL;

-- AlterEnum: audit event for an admin changing a client's PKCE requirement.
ALTER TYPE "AdminAuditEvent" ADD VALUE IF NOT EXISTS 'OAUTH_CLIENT_PKCE_REQUIREMENT_UPDATED' AFTER 'OAUTH_CLIENT_REFRESH_ROTATION_UPDATED';

COMMIT;
