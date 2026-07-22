-- Finding RTOK-08 / Ticket SEC-042: absolute-lifetime ceiling for refresh tokens, independent of
-- rotation activity, confirmed with the team as 30 days.
--
-- Added nullable first, backfilled for existing rows, then made NOT NULL — existing rows are
-- backfilled from their own created_at + 30 days (a grandfathering choice: an existing session
-- gets a full 30-day window measured from when it was first issued, same as any new session
-- would, rather than being retroactively judged against a clock that started before this
-- ceiling existed).
ALTER TABLE "refresh_tokens" ADD COLUMN "absolute_expires_at" TIMESTAMP(3);

UPDATE "refresh_tokens" SET "absolute_expires_at" = "createdAt" + INTERVAL '30 days' WHERE "absolute_expires_at" IS NULL;

ALTER TABLE "refresh_tokens" ALTER COLUMN "absolute_expires_at" SET NOT NULL;
