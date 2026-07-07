-- The original workspaces migration backfilled audit_logs.workspace_id from each entry's
-- linked client, but the application code that writes NEW audit logs never actually stamped
-- workspace_id at insert time (fixed separately in audit.repository.ts) — so every audit log
-- created between that migration and the code fix has a null workspace_id despite having a
-- client_id, and leaks across every workspace view. Re-run the same backfill to catch those.
UPDATE "audit_logs" a
SET "workspace_id" = c."workspace_id"
FROM "clients" c
WHERE a."client_id" = c."id" AND a."workspace_id" IS NULL;
