-- Turn the unused "organisations" placeholder table into the real Workspace feature.
ALTER TABLE "organisations" RENAME TO "workspaces";
ALTER TABLE "workspaces" RENAME CONSTRAINT "organisations_pkey" TO "workspaces_pkey";
ALTER TABLE "workspaces" RENAME CONSTRAINT "organisations_owner_id_fkey" TO "workspaces_owner_id_fkey";
ALTER INDEX "organisations_owner_id_idx" RENAME TO "workspaces_owner_id_idx";

-- New Workspace fields
ALTER TABLE "workspaces" ADD COLUMN "slug" TEXT;
ALTER TABLE "workspaces" ADD COLUMN "logoUri" TEXT;
ALTER TABLE "workspaces" ADD COLUMN "stage" TEXT NOT NULL DEFAULT 'dev';

-- Backfill: every existing user gets a "Personal" workspace. Slugs are globally unique,
-- so the backfilled ones are suffixed with a slice of the owner's own id.
INSERT INTO "workspaces" ("id", "name", "slug", "stage", "owner_id", "createdAt", "updatedAt")
SELECT gen_random_uuid(), 'Personal', 'personal-' || substr(u."id"::text, 1, 8), 'dev', u."id", now(), now()
FROM "users" u
WHERE NOT EXISTS (SELECT 1 FROM "workspaces" w WHERE w."owner_id" = u."id");

ALTER TABLE "workspaces" ALTER COLUMN "slug" SET NOT NULL;
CREATE UNIQUE INDEX "workspaces_slug_key" ON "workspaces"("slug");

-- Client -> Workspace
ALTER TABLE "clients" ADD COLUMN "workspace_id" UUID;
UPDATE "clients" c
SET "workspace_id" = w."id"
FROM "workspaces" w
WHERE w."owner_id" = c."owner_id";
ALTER TABLE "clients" ALTER COLUMN "workspace_id" SET NOT NULL;
CREATE INDEX "clients_workspace_id_idx" ON "clients"("workspace_id");
ALTER TABLE "clients" ADD CONSTRAINT "clients_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- WebhookSubscription -> Workspace
ALTER TABLE "webhook_subscriptions" ADD COLUMN "workspace_id" UUID;
UPDATE "webhook_subscriptions" wh
SET "workspace_id" = w."id"
FROM "workspaces" w
WHERE w."owner_id" = wh."owner_id";
ALTER TABLE "webhook_subscriptions" ALTER COLUMN "workspace_id" SET NOT NULL;
CREATE INDEX "webhook_subscriptions_workspace_id_idx" ON "webhook_subscriptions"("workspace_id");
ALTER TABLE "webhook_subscriptions" ADD CONSTRAINT "webhook_subscriptions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ApiKey -> Workspace
ALTER TABLE "api_keys" ADD COLUMN "workspace_id" UUID;
UPDATE "api_keys" k
SET "workspace_id" = w."id"
FROM "workspaces" w
WHERE w."owner_id" = k."owner_id";
ALTER TABLE "api_keys" ALTER COLUMN "workspace_id" SET NOT NULL;
CREATE INDEX "api_keys_workspace_id_idx" ON "api_keys"("workspace_id");
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AuditLog -> Workspace (nullable: not every audit event is tied to a client/workspace;
-- best-effort backfill via each entry's linked client, where one exists)
ALTER TABLE "audit_logs" ADD COLUMN "workspace_id" UUID;
UPDATE "audit_logs" a
SET "workspace_id" = c."workspace_id"
FROM "clients" c
WHERE a."client_id" = c."id";
CREATE INDEX "audit_logs_workspace_id_idx" ON "audit_logs"("workspace_id");
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;
