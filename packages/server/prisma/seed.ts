import "dotenv/config"
import { PrismaClient } from "../src/generated/prisma/client.js"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import bcrypt from "bcrypt"
import crypto from "crypto"
import { ADMIN_PERMISSIONS, DEFAULT_ADMIN_ROLES } from "../src/admin-rbac/permissions.catalog.js"

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

// Bootstraps the one global "system" Application + OAuthClient used to sign dashboard-login
// tokens, matching what systemClientService lazily creates at runtime — done explicitly here
// so a freshly-seeded database already has it rather than creating it on first login.
async function ensureSystemClient(ownerId: string, workspaceId: string): Promise<void> {

    const existing = await prisma.oAuthClient.findFirst({
        where: { name: "system", application: { name: "system" } },
    });

    if (existing) return;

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
            // CLIENT_SECRET_POST, not CLIENT_SECRET_BASIC — matches client.repository.ts's
            // create() default (Ticket SEC-008 data-correctness check): the token endpoint only
            // ever reads client_secret from the request body, never an Authorization: Basic
            // header.
            tokenEndpointAuthMethod: "CLIENT_SECRET_POST",
            pkceRequired: false,
            enabled: true,
        },
    });

    console.log("System application bootstrapped");
}

// Upserts every AdminPermission and the default system AdminRoles (instructions.md Phase 1),
// idempotent so it's safe to re-run against an already-seeded database.
async function seedAdminRbac(): Promise<Map<string, string>> {

    const permissionIdByName = new Map<string, string>();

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
            if (!permissionId) continue;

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

// Seed data for the "plans" table backing apps/authcore-console's /upgrade page.
// Every price and comparison-table cell value here must match, verbatim, the values that
// were previously hardcoded in apps/authcore-console/src/app/upgrade/page.tsx's PLANS and
// COMPARISON arrays — this seed is what makes the DB-backed page render identically to the
// old fully-static one. featureKey values are booleans encoded as the strings "true"/"false"
// (parsed back into real booleans on the frontend) or a literal display string for
// non-boolean cells (counts, "Unlimited", "CSV", etc.).
interface PlanSeed {
    key: string;
    priceMonthly: number | null;
    priceAnnual: number | null;
    sortOrder: number;
    features: Record<string, string>;
}

const PLAN_SEED: PlanSeed[] = [
    {
        key: "free",
        priceMonthly: 0,
        priceAnnual: 0,
        sortOrder: 0,
        features: {
            "limits.oauthClients": "5",
            "limits.monthlyTokenIssuances": "5,000",
            "limits.auditLogRetention": "7 days",
            "limits.activeSigningKeys": "1",
            "limits.apiKeys": "2",
            "core.oauthOidc": "true",
            "core.authCodePkce": "true",
            "core.clientCredentials": "true",
            "core.refreshTokens": "true",
            "core.tokenRevocationIntrospection": "true",
            "core.jwksDiscovery": "true",
            "core.mfaSupport": "true",
            "integrations.webhooks": "false",
            "integrations.authAnalytics": "false",
            "integrations.auditLogExport": "false",
            "teams.orgsTeams": "false",
            "teams.membersPerOrg": "—",
            "teams.customBranding": "false",
            "teams.environments": "false",
            "teams.clientSecretRotation": "false",
            "enterprise.customDomains": "false",
            "enterprise.ssoSaml": "false",
            "enterprise.scimProvisioning": "false",
            "enterprise.threatDetection": "false",
            "enterprise.autoKeyRotation": "false",
            "enterprise.siemIntegrations": "false",
            "enterprise.dedicatedSupport": "false",
        },
    },
    {
        key: "pro",
        priceMonthly: 19,
        priceAnnual: 15,
        sortOrder: 1,
        features: {
            "limits.oauthClients": "25",
            "limits.monthlyTokenIssuances": "100,000",
            "limits.auditLogRetention": "30 days",
            "limits.activeSigningKeys": "5",
            "limits.apiKeys": "20",
            "core.oauthOidc": "true",
            "core.authCodePkce": "true",
            "core.clientCredentials": "true",
            "core.refreshTokens": "true",
            "core.tokenRevocationIntrospection": "true",
            "core.jwksDiscovery": "true",
            "core.mfaSupport": "true",
            "integrations.webhooks": "true",
            "integrations.authAnalytics": "true",
            "integrations.auditLogExport": "false",
            "teams.orgsTeams": "false",
            "teams.membersPerOrg": "—",
            "teams.customBranding": "false",
            "teams.environments": "false",
            "teams.clientSecretRotation": "false",
            "enterprise.customDomains": "false",
            "enterprise.ssoSaml": "false",
            "enterprise.scimProvisioning": "false",
            "enterprise.threatDetection": "false",
            "enterprise.autoKeyRotation": "false",
            "enterprise.siemIntegrations": "false",
            "enterprise.dedicatedSupport": "false",
        },
    },
    {
        key: "business",
        priceMonthly: 59,
        priceAnnual: 47,
        sortOrder: 2,
        features: {
            "limits.oauthClients": "Unlimited",
            "limits.monthlyTokenIssuances": "500,000",
            "limits.auditLogRetention": "180 days",
            "limits.activeSigningKeys": "Unlimited",
            "limits.apiKeys": "Unlimited",
            "core.oauthOidc": "true",
            "core.authCodePkce": "true",
            "core.clientCredentials": "true",
            "core.refreshTokens": "true",
            "core.tokenRevocationIntrospection": "true",
            "core.jwksDiscovery": "true",
            "core.mfaSupport": "true",
            "integrations.webhooks": "true",
            "integrations.authAnalytics": "true",
            "integrations.auditLogExport": "CSV",
            "teams.orgsTeams": "true",
            "teams.membersPerOrg": "25",
            "teams.customBranding": "true",
            "teams.environments": "true",
            "teams.clientSecretRotation": "true",
            "enterprise.customDomains": "false",
            "enterprise.ssoSaml": "false",
            "enterprise.scimProvisioning": "false",
            "enterprise.threatDetection": "false",
            "enterprise.autoKeyRotation": "false",
            "enterprise.siemIntegrations": "false",
            "enterprise.dedicatedSupport": "false",
        },
    },
    {
        key: "enterprise",
        priceMonthly: null,
        priceAnnual: null,
        sortOrder: 3,
        features: {
            "limits.oauthClients": "Unlimited",
            "limits.monthlyTokenIssuances": "Custom",
            "limits.auditLogRetention": "1 year (custom)",
            "limits.activeSigningKeys": "Unlimited",
            "limits.apiKeys": "Unlimited",
            "core.oauthOidc": "true",
            "core.authCodePkce": "true",
            "core.clientCredentials": "true",
            "core.refreshTokens": "true",
            "core.tokenRevocationIntrospection": "true",
            "core.jwksDiscovery": "true",
            "core.mfaSupport": "true",
            "integrations.webhooks": "true",
            "integrations.authAnalytics": "true",
            "integrations.auditLogExport": "Full",
            "teams.orgsTeams": "Unlimited",
            "teams.membersPerOrg": "Unlimited",
            "teams.customBranding": "true",
            "teams.environments": "true",
            "teams.clientSecretRotation": "Automatic",
            "enterprise.customDomains": "true",
            "enterprise.ssoSaml": "true",
            "enterprise.scimProvisioning": "true",
            "enterprise.threatDetection": "true",
            "enterprise.autoKeyRotation": "true",
            "enterprise.siemIntegrations": "true",
            "enterprise.dedicatedSupport": "true",
        },
    },
];

// Idempotent — safe to re-run against an already-seeded database, and re-running after
// editing PLAN_SEED above is the intended way to update pricing/limits without a manual
// DB edit (the admin UI at /internal-admin/plans is the other way).
async function seedPlans(): Promise<void> {

    for (const planSeed of PLAN_SEED) {

        const plan = await prisma.plan.upsert({
            where: { key: planSeed.key },
            update: {
                priceMonthly: planSeed.priceMonthly,
                priceAnnual: planSeed.priceAnnual,
                sortOrder: planSeed.sortOrder,
            },
            create: {
                key: planSeed.key,
                priceMonthly: planSeed.priceMonthly,
                priceAnnual: planSeed.priceAnnual,
                sortOrder: planSeed.sortOrder,
            },
        });

        for (const [featureKey, value] of Object.entries(planSeed.features)) {
            await prisma.planFeatureValue.upsert({
                where: { planId_featureKey: { planId: plan.id, featureKey } },
                update: { value },
                create: { planId: plan.id, featureKey, value },
            });
        }
    }

    console.log(`Plans: seeded ${PLAN_SEED.length} plans with feature values`);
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
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- local demo seed data only, never used in production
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
                // CLIENT_SECRET_POST, not CLIENT_SECRET_BASIC — matches client.repository.ts's
            // create() default (Ticket SEC-008 data-correctness check): the token endpoint only
            // ever reads client_secret from the request body, never an Authorization: Basic
            // header.
            tokenEndpointAuthMethod: "CLIENT_SECRET_POST",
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

    await seedPlans();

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
