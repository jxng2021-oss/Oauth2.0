-- Application-level Identity Management: developers can define custom Roles and Permissions for
-- their own Application's end-users, group users together, and assign Roles both directly and
-- via Groups. Strictly scoped to one Application — never shared across Applications/Workspaces.

-- CreateTable
CREATE TABLE "application_roles" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_permissions" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_role_permissions" (
    "id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_user_roles" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_by" UUID,

    CONSTRAINT "application_user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_groups" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_group_members" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "added_by" UUID,

    CONSTRAINT "application_group_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_group_roles" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_by" UUID,

    CONSTRAINT "application_group_roles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "application_roles_application_id_name_key" ON "application_roles"("application_id", "name");
CREATE INDEX "application_roles_application_id_idx" ON "application_roles"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_permissions_application_id_key_key" ON "application_permissions"("application_id", "key");
CREATE INDEX "application_permissions_application_id_idx" ON "application_permissions"("application_id");
CREATE INDEX "application_permissions_application_id_resource_idx" ON "application_permissions"("application_id", "resource");

-- CreateIndex
CREATE UNIQUE INDEX "application_role_permissions_role_id_permission_id_key" ON "application_role_permissions"("role_id", "permission_id");
CREATE INDEX "application_role_permissions_role_id_idx" ON "application_role_permissions"("role_id");
CREATE INDEX "application_role_permissions_permission_id_idx" ON "application_role_permissions"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_user_roles_user_id_role_id_key" ON "application_user_roles"("user_id", "role_id");
CREATE INDEX "application_user_roles_application_id_idx" ON "application_user_roles"("application_id");
CREATE INDEX "application_user_roles_user_id_idx" ON "application_user_roles"("user_id");
CREATE INDEX "application_user_roles_role_id_idx" ON "application_user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_groups_application_id_name_key" ON "application_groups"("application_id", "name");
CREATE INDEX "application_groups_application_id_idx" ON "application_groups"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_group_members_group_id_user_id_key" ON "application_group_members"("group_id", "user_id");
CREATE INDEX "application_group_members_group_id_idx" ON "application_group_members"("group_id");
CREATE INDEX "application_group_members_user_id_idx" ON "application_group_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_group_roles_group_id_role_id_key" ON "application_group_roles"("group_id", "role_id");
CREATE INDEX "application_group_roles_group_id_idx" ON "application_group_roles"("group_id");
CREATE INDEX "application_group_roles_role_id_idx" ON "application_group_roles"("role_id");

-- AddForeignKey
ALTER TABLE "application_roles" ADD CONSTRAINT "application_roles_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_permissions" ADD CONSTRAINT "application_permissions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_role_permissions" ADD CONSTRAINT "application_role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "application_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_role_permissions" ADD CONSTRAINT "application_role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "application_permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_user_roles" ADD CONSTRAINT "application_user_roles_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_user_roles" ADD CONSTRAINT "application_user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_user_roles" ADD CONSTRAINT "application_user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "application_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_groups" ADD CONSTRAINT "application_groups_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_group_members" ADD CONSTRAINT "application_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "application_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_group_members" ADD CONSTRAINT "application_group_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_group_roles" ADD CONSTRAINT "application_group_roles_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "application_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "application_group_roles" ADD CONSTRAINT "application_group_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "application_roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterEnum
ALTER TYPE "public"."AuditResourceType" ADD VALUE IF NOT EXISTS 'ROLE';
ALTER TYPE "public"."AuditResourceType" ADD VALUE IF NOT EXISTS 'PERMISSION';
ALTER TYPE "public"."AuditResourceType" ADD VALUE IF NOT EXISTS 'GROUP';

-- AlterEnum
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'ROLE_CREATED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'ROLE_UPDATED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'ROLE_ARCHIVED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'ROLE_UNARCHIVED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'ROLE_DELETED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'PERMISSION_CREATED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'PERMISSION_UPDATED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'PERMISSION_DELETED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'ROLE_PERMISSION_ASSIGNED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'ROLE_PERMISSION_REMOVED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_CREATED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_UPDATED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_ARCHIVED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_UNARCHIVED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_DELETED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_MEMBER_ADDED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_MEMBER_REMOVED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_ROLE_ASSIGNED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'GROUP_ROLE_REMOVED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'USER_ROLE_ASSIGNED';
ALTER TYPE "public"."AuditAction" ADD VALUE IF NOT EXISTS 'USER_ROLE_REMOVED';
