// Real-database fixtures for the integration suite. Every fixture gets a unique suffix so test
// files never collide, and cleanup() removes exactly what was created (children first).
import crypto from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";

export const sha256Hex = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
export const pkceChallenge = (verifier: string) => crypto.createHash("sha256").update(verifier).digest("base64url");

export async function createClientFixture(
    opts: { allowedScopes?: string; offlineAccessRequired?: boolean; applicationName?: string } = {}
) {
    const tag = crypto.randomBytes(6).toString("hex");
    const user = await prisma.user.create({
        data: { email: `int-${tag}@example.test`, passwordHash: "not-a-real-hash", emailVerified: true },
    });
    const workspace = await prisma.workspace.create({
        data: { name: `int ${tag}`, slug: `int-${tag}`, ownerId: user.id },
    });
    const application = await prisma.application.create({
        data: { name: opts.applicationName ?? `int app ${tag}`, ownerId: user.id, workspaceId: workspace.id },
    });
    const client = await prisma.oAuthClient.create({
        data: {
            applicationId: application.id,
            name: "integration",
            clientId: `int-client-${tag}`,
            clientType: "PUBLIC",
            tokenEndpointAuthMethod: "NONE",
            allowedScopes: opts.allowedScopes ?? "openid profile email offline_access",
            ...(opts.offlineAccessRequired === undefined ? {} : { offlineAccessRequired: opts.offlineAccessRequired }),
        },
    });

    async function cleanup() {
        const where = { oauthClientId: client.id };
        await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: user.id }, where] } }).catch(() => undefined);
        await prisma.authorizationCode.deleteMany({ where });
        await prisma.accessToken.deleteMany({ where });
        await prisma.refreshToken.deleteMany({ where });
        await prisma.signingKey.deleteMany({ where });
        await prisma.oAuthClient.delete({ where: { id: client.id } });
        await prisma.application.delete({ where: { id: application.id } });
        await prisma.workspace.delete({ where: { id: workspace.id } });
        await prisma.user.delete({ where: { id: user.id } });
    }

    return { tag, user, workspace, application, client, cleanup };
}

export async function disconnect() {
    await prisma.$disconnect();
    await redis.quit();
}
