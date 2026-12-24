import type { Request, Response, NextFunction } from "express";
import { UAParser } from "ua-parser-js";
import { prisma } from "../lib/prisma.js";
import { clientRepository } from "../clients/client.repository.js";
import { keyService } from "../keys/key.service.js";
import { apiKeyRepository } from "../api-keys/api-keys.repository.js";
import { serialize as serializeApiKey } from "../api-keys/api-keys.controller.js";
import { webhookRepository } from "../webhooks/webhooks.repository.js";

// Sessions, Signing Keys, API Keys, and Webhooks all stay OAuthClient-scoped in the backend
// (each client has its own independent keys/sessions/webhooks) — these endpoints aggregate
// across every OAuth client belonging to one Application, attaching a `client` field to each
// row so the console can render a "Client" column instead of showing one client at a time.
// Mutations (revoke a session, rotate a key, delete a webhook/API key) stay on the existing
// per-client endpoints under /clients/:id/... — the frontend already has the row's client id.

function parseDeviceInfo(userAgent: string | null) {
    if (!userAgent) return { browser: "Unknown", os: "Unknown", deviceType: "desktop" };
    const parser = new UAParser(userAgent);
    const browser = parser.getBrowser();
    const os = parser.getOS();
    const device = parser.getDevice();
    return {
        browser: [browser.name, browser.version].filter(Boolean).join(" ") || "Unknown",
        os: [os.name, os.version].filter(Boolean).join(" ") || "Unknown",
        deviceType: device.type ?? "desktop",
    };
}

export const applicationAggregatesController = {
    async sessions(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const clients = await clientRepository.findAllByApplication(applicationId);
            const clientById = new Map(clients.map((c) => [c.id, c]));

            const sessions = await prisma.refreshToken.findMany({
                where: {
                    oauthClientId: { in: clients.map((c) => c.id) },
                    revokedAt: null,
                    expiresAt: { gt: new Date() },
                },
                include: {
                    user: { select: { id: true, email: true, username: true, givenName: true, familyName: true } },
                },
                orderBy: { createdAt: "desc" },
            });

            res.json({
                sessions: sessions.map((s) => ({
                    id: s.id,
                    userId: s.userId,
                    name:
                        [s.user.givenName, s.user.familyName].filter(Boolean).join(" ") ||
                        s.user.username ||
                        s.user.email,
                    email: s.user.email,
                    ipAddress: s.ipAddress,
                    device: parseDeviceInfo(s.userAgent),
                    createdAt: s.createdAt,
                    expiresAt: s.expiresAt,
                    client: clientById.get(s.oauthClientId)
                        ? {
                              id: s.oauthClientId,
                              name: clientById.get(s.oauthClientId)!.name,
                              platform: clientById.get(s.oauthClientId)!.platform,
                          }
                        : null,
                })),
            });
        } catch (err) {
            next(err);
        }
    },

    async signingKeys(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const clients = await clientRepository.findAllByApplication(applicationId);

            const perClientKeys = await Promise.all(
                clients.map(async (client) => {
                    const keys = await keyService.listKeys(client.id);
                    return keys.map((key) => ({
                        ...key,
                        client: { id: client.id, name: client.name, platform: client.platform },
                    }));
                })
            );

            res.json({ keys: perClientKeys.flat() });
        } catch (err) {
            next(err);
        }
    },

    async apiKeys(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const clients = await clientRepository.findAllByApplication(applicationId);

            const perClientKeys = await Promise.all(
                clients.map(async (client) => {
                    const keys = await apiKeyRepository.findByClient(client.id);
                    return keys.map((key) => ({
                        ...serializeApiKey(key),
                        client: { id: client.id, name: client.name, platform: client.platform },
                    }));
                })
            );

            res.json(perClientKeys.flat());
        } catch (err) {
            next(err);
        }
    },

    async webhooks(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const clients = await clientRepository.findAllByApplication(applicationId);

            const perClientWebhooks = await Promise.all(
                clients.map(async (client) => {
                    const subs = await webhookRepository.findByClient(client.id);
                    return subs.map(({ secret, ownerId, oauthClientId, isActive, ...rest }) => ({
                        ...rest,
                        oauthClientId,
                        client: { id: client.id, name: client.name, platform: client.platform },
                    }));
                })
            );

            res.json(perClientWebhooks.flat());
        } catch (err) {
            next(err);
        }
    },

    // MFA/Passkey adoption stats for the console's Security page — every user who has ever
    // consented to this application (i.e. actually signed in through it) is the denominator;
    // numerators are how many of them have personal MFA/a passkey enrolled. Mirrors the
    // UserConsent -> User join application-users.controller.ts already uses for its per-row
    // display, just aggregated into counts instead of a list.
    async securityStats(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const consentedUsers = await prisma.userConsent.findMany({
                where: { applicationId },
                select: { userId: true, user: { select: { mfaEnabled: true } } },
            });

            const totalUsers = consentedUsers.length;
            const mfaEnrolledCount = consentedUsers.filter((c) => c.user.mfaEnabled).length;

            const passkeyEnrolledCount =
                totalUsers === 0
                    ? 0
                    : await prisma.user.count({
                          where: {
                              id: { in: consentedUsers.map((c) => c.userId) },
                              passkeys: { some: {} },
                          },
                      });

            const pct = (n: number) => (totalUsers === 0 ? 0 : Math.round((n / totalUsers) * 100));

            res.json({
                totalUsers,
                mfaEnrolledCount,
                mfaEnrolledPct: pct(mfaEnrolledCount),
                passkeyEnrolledCount,
                passkeyEnrolledPct: pct(passkeyEnrolledCount),
            });
        } catch (err) {
            next(err);
        }
    },
};
