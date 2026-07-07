import "dotenv/config"
import { PrismaClient } from "../src/generated/prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import bcrypt from "bcrypt"
import crypto from "crypto"

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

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

    // Every user gets a "Personal" workspace — clients now require one
    const adminWorkspace = await prisma.workspace.upsert({
        where: { slug: "personal-admin" },
        update: {},
        create: { name: "Personal", slug: "personal-admin", stage: "dev", ownerId: admin.id },
    });

    // Generate valid UUIDs for clients
    const systemAdminClientId = crypto.randomUUID(); // Valid UUID
    const systemTestClientId = crypto.randomUUID();  // Valid UUID
    const demoClientId = crypto.randomUUID();        // Valid UUID

    // System client for admin
    await prisma.client.upsert({
        where: { id: systemAdminClientId },
        update: {},
        create: {
            id: systemAdminClientId,
            name: "system",
            description: "Internal system client for dashboard login",
            clientType: "CONFIDENTIAL",
            allowedScopes: "openid profile email",
            ownerId: admin.id,
            workspaceId: adminWorkspace.id,
            isActive: true,
        },
    });

    console.log("System client created for admin:", systemAdminClientId);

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

    // System client for test user
    await prisma.client.upsert({
        where: { id: systemTestClientId },
        update: {},
        create: {
            id: systemTestClientId,
            name: "system",
            description: "Internal system client for dashboard login",
            clientType: "CONFIDENTIAL",
            allowedScopes: "openid profile email",
            ownerId: testUser.id,
            workspaceId: testWorkspace.id,
            isActive: true,
        },
    });

    console.log("System client created for test user:", systemTestClientId);

    // Demo OAuth client
    const demoClientSecret = "demo-secret-change-in-production";
    const secretHash = await bcrypt.hash(demoClientSecret, 12);

    const demoClient = await prisma.client.upsert({
        where: { id: demoClientId },
        update: {},
        create: {
            id: demoClientId,
            clientSecretHash: secretHash,
            name: "Demo Application",
            description: "A demo OAuth client for testing the full flow",
            clientType: "CONFIDENTIAL",
            allowedScopes: "openid profile email offline_access",
            ownerId: testUser.id,
            workspaceId: testWorkspace.id,
            isActive: true,
        },
    });

    console.log("Demo OAuth client:", demoClient.id);

    // Demo client redirect URIs
    const redirectUris = [
        "http://localhost:3000/callback",
        "http://localhost:3001/callback",
    ];

    for (const uri of redirectUris) {
        await prisma.clientRedirectUri.upsert({
            where: {
                clientId_redirectUri: {
                    clientId: demoClient.id,
                    redirectUri: uri,
                },
            },
            update: {},
            create: {
                clientId: demoClient.id,
                redirectUri: uri,
            },
        });
    }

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