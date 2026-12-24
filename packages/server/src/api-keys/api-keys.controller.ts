import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { apiKeyRepository } from "./api-keys.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";

const KEY_PREFIX = "ak_live_";
const EXPIRY_DAYS: Record<string, number | null> = {
    "30d": 30,
    "90d": 90,
    "180d": 180,
    "365d": 365,
    "never": null,
};

function hash(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex");
}

// Status is derived, not stored — keeps the schema simple while DISABLED/etc.
// can be added later as a real column without a migration for this v1.
export function statusOf(key: { revokedAt: Date | null; expiresAt: Date | null }): "ACTIVE" | "REVOKED" | "EXPIRED" {
    if (key.revokedAt) return "REVOKED";
    if (key.expiresAt && key.expiresAt < new Date()) return "EXPIRED";
    return "ACTIVE";
}

export function serialize(key: {
    id: string;
    name: string;
    description: string | null;
    keyPrefix: string;
    lastUsedAt: Date | null;
    expiresAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
}) {
    return {
        id: key.id,
        name: key.name,
        description: key.description,
        keyPrefix: key.keyPrefix,
        status: statusOf(key),
        lastUsedAt: key.lastUsedAt,
        expiresAt: key.expiresAt,
        createdAt: key.createdAt,
    };
}

export const apiKeyController = {

    async create(req: Request, res: Response, next: NextFunction) {

        try {

            const oauthClientId = req.params.id as string;
            const { name, description, expiresIn } = req.body as {
                name?: string;
                description?: string;
                expiresIn?: string;
            };

            if (!name || !name.trim()) {
                throw new AppError(400, "invalid_request", "name is required");
            }

            // Own keys only: `in` also matched inherited names like "constructor" or "toString",
            // which then produced an Invalid Date and a 500.
            if (expiresIn && !Object.hasOwn(EXPIRY_DAYS, expiresIn)) {
                throw new AppError(400, "invalid_request", "Invalid expiresIn value");
            }

            const days = expiresIn ? EXPIRY_DAYS[expiresIn] : null;
            const expiresAt = days ? new Date(Date.now() + days * 24 * 60 * 60 * 1000) : undefined;

            const rawKey = `${KEY_PREFIX}${crypto.randomBytes(24).toString("hex")}`;
            const keyPrefix = rawKey.slice(0, KEY_PREFIX.length + 4);

            const apiKey = await apiKeyRepository.create({
                name: name.trim(),
                description: description?.trim() || undefined,
                keyPrefix,
                keyHash: hash(rawKey),
                ownerId: req.user!.id,
                oauthClientId,
                expiresAt,
            });

            await auditService.logApiKeyCreated(req.user!.id, apiKey.id, oauthClientId, req.ip, req.get("User-Agent"));

            res.status(201).json({
                ...serialize(apiKey),
                key: rawKey, // only shown once
            });
        } catch (err) {
            next(err);
        }
    },

    async list(req: Request, res: Response, next: NextFunction) {

        try {

            const oauthClientId = req.params.id as string;
            const keys = await apiKeyRepository.findByClient(oauthClientId);
            res.json(keys.map(serialize));
        } catch (err) {
            next(err);
        }
    },

    async revoke(req: Request, res: Response, next: NextFunction) {

        try {

            const oauthClientId = req.params.id as string;
            const { apiKeyId } = req.params;
            const apiKey = await apiKeyRepository.findById(apiKeyId as string);

            if (!apiKey || apiKey.ownerId !== req.user!.id || apiKey.oauthClientId !== oauthClientId) {
                throw new AppError(404, "not_found", "API key not found");
            }

            if (apiKey.revokedAt) {
                res.json(serialize(apiKey));
                return;
            }

            const revoked = await apiKeyRepository.revoke(apiKeyId as string);
            await auditService.logApiKeyRevoked(req.user!.id, apiKey.id, oauthClientId, req.ip, req.get("User-Agent"));

            res.json(serialize(revoked));
        } catch (err) {
            next(err);
        }
    },
};
