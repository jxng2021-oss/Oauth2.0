import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import bcrypt from "bcrypt";
import crypto from "crypto";
import { ADMIN_PERMISSIONS, DEFAULT_ADMIN_ROLES } from "../src/admin-rbac/permissions.catalog";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });
// Bootstraps the one global "system" Application + OAuthClient used to sign dashboard-login
// tokens, matching what systemClientService lazily creates at runtime — done explicitly here
// so a freshly-seeded database already has it rather than creating it on first login.
async function ensureSystemClient(ownerId, workspaceId) {
    const existing = await prisma.oAuthClient.findFirst({
        where: { name: "system", application: { name: "system" } },
    });
    if (existing)
        return;
    const application = await prisma.application.create({
        data: {
            name: "system",
            description: "Internal AuthCore system application — signs dashboard-login tokens for every user",
            ownerId,
            workspaceId,
            isActive: true,
        },
    });
    await prisma.oAuthClient.create({
        data: {
            applicationId: application.id,
            name: "system",
            clientId: crypto.randomUUID(),
            clientType: "CONFIDENTIAL",
            allowedScopes: "openid profile email",
            grantTypes: ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
            responseTypes: ["CODE"],
            tokenEndpointAuthMethod: "CLIENT_SECRET_BASIC",
            pkceRequired: false,
            enabled: true,
        },
    });
    console.log("System application bootstrapped");
}
// Upserts every AdminPermission and the default system AdminRoles (instructions.md Phase 1),
// idempotent so it's safe to re-run against an already-seeded database.
async function seedAdminRbac() {
    const permissionIdByName = new Map();
    for (const perm of ADMIN_PERMISSIONS) {
        const row = await prisma.adminPermission.upsert({
            where: { name: perm.name },
            update: { description: perm.description, category: perm.category },
            create: perm,
        });
        permissionIdByName.set(perm.name, row.id);
    }
    for (const roleDef of DEFAULT_ADMIN_ROLES) {
        const role = await prisma.adminRole.upsert({
            where: { name: roleDef.name },
            update: { description: roleDef.description, isSystem: true },
            create: { name: roleDef.name, description: roleDef.description, isSystem: true },
        });
        for (const permName of roleDef.permissions) {
            const permissionId = permissionIdByName.get(permName);
            if (!permissionId)
                continue;
            await prisma.adminRolePermission.upsert({
                where: { roleId_permissionId: { roleId: role.id, permissionId } },
                update: {},
                create: { roleId: role.id, permissionId },
            });
        }
    }
    console.log(`Admin RBAC: ${ADMIN_PERMISSIONS.length} permissions, ${DEFAULT_ADMIN_ROLES.length} default roles`);
    const roles = await prisma.adminRole.findMany({ where: { name: { in: DEFAULT_ADMIN_ROLES.map((r) => r.name) } } });
    return new Map(roles.map((r) => [r.name, r.id]));
}
async function main() {
    console.log("Seeding database...");
    // Admin user
    const adminPasswordHash = await bcrypt.hash("admin123", 12);
    const admin = await prisma.user.upsert({
        where: { email: "admin@oauth2.dev" },
        update: {},
        create: {
            email: "admin@oauth2.dev",
            username: "admin",
            passwordHash: adminPasswordHash,
            givenName: "Admin",
            familyName: "User",
            role: "ADMIN",
            emailVerified: true,
        },
    });
    console.log("Admin user:", admin.email);
    const adminRoleIdByName = await seedAdminRbac();
    const superAdminRoleId = adminRoleIdByName.get("SUPER_ADMIN");
    if (superAdminRoleId) {
        await prisma.adminUserRole.upsert({
            where: { userId_roleId: { userId: admin.id, roleId: superAdminRoleId } },
            update: {},
            create: { userId: admin.id, roleId: superAdminRoleId },
        });
        console.log("Granted SUPER_ADMIN internal role to", admin.email);
    }
    // Every user gets a "Personal" workspace — applications now require one
    const adminWorkspace = await prisma.workspace.upsert({
        where: { slug: "personal-admin" },
        update: {},
        create: { name: "Personal", slug: "personal-admin", stage: "dev", ownerId: admin.id },
    });
    await ensureSystemClient(admin.id, adminWorkspace.id);
    // Test user
    const testPasswordHash = await bcrypt.hash("password123", 12);
    const testUser = await prisma.user.upsert({
        where: { email: "test@test.com" },
        update: {},
        create: {
            email: "test@test.com",
            username: "testuser",
            passwordHash: testPasswordHash,
            givenName: "Test",
            familyName: "User",
            role: "USER",
            emailVerified: true,
        },
    });
    console.log("Test user:", testUser.email);
    const testWorkspace = await prisma.workspace.upsert({
        where: { slug: "personal-testuser" },
        update: {},
        create: { name: "Personal", slug: "personal-testuser", stage: "dev", ownerId: testUser.id },
    });
    // Demo application + its OAuth client
    const demoClientSecret = "demo-secret-change-in-production";
    const secretHash = await bcrypt.hash(demoClientSecret, 12);
    let demoApplication = await prisma.application.findFirst({
        where: { name: "Demo Application", ownerId: testUser.id },
    });
    if (!demoApplication) {
        demoApplication = await prisma.application.create({
            data: {
                name: "Demo Application",
                description: "A demo application for testing the full OAuth flow",
                ownerId: testUser.id,
                workspaceId: testWorkspace.id,
                isActive: true,
            },
        });
    }
    let demoOAuthClient = await prisma.oAuthClient.findFirst({
        where: { applicationId: demoApplication.id },
    });
    const redirectUris = [
        "http://localhost:3000/callback",
        "http://localhost:3001/callback",
    ];
    if (!demoOAuthClient) {
        demoOAuthClient = await prisma.oAuthClient.create({
            data: {
                applicationId: demoApplication.id,
                name: "Web",
                clientId: crypto.randomUUID(),
                clientSecretHash: secretHash,
                clientType: "CONFIDENTIAL",
                allowedScopes: "openid profile email offline_access",
                grantTypes: ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
                responseTypes: ["CODE"],
                tokenEndpointAuthMethod: "CLIENT_SECRET_BASIC",
                pkceRequired: true,
                enabled: true,
                redirectUris: {
                    create: redirectUris.map((uri) => ({ redirectUri: uri })),
                },
            },
        });
    }
    console.log("Demo application:", demoApplication.id);
    console.log("Demo OAuth client_id:", demoOAuthClient.clientId);
    console.log("Redirect URIs added for demo client");
    console.log("Seeding complete");
}
main()
    .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
});
